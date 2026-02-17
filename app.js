"use strict";

// ==================
// CONSTANTS
// ==================
const GEO_URL = "https://geocoding-api.open-meteo.com/v1/search";
const REV_URL = "https://api.bigdatacloud.net/data/reverse-geocode-client";
const WX_URL  = "https://api.open-meteo.com/v1/forecast";
const AQI_URL = "https://air-quality-api.open-meteo.com/v1/air-quality";
const CACHE_TTL = 10 * 60 * 1000; // 10 minutes

const WX_DESC = {
  0:"Clear sky",1:"Mainly clear",2:"Partly cloudy",3:"Overcast",
  45:"Fog",48:"Rime fog",51:"Light drizzle",53:"Moderate drizzle",
  55:"Dense drizzle",56:"Light freezing drizzle",57:"Dense freezing drizzle",
  61:"Slight rain",63:"Moderate rain",65:"Heavy rain",
  66:"Light freezing rain",67:"Heavy freezing rain",71:"Slight snow",
  73:"Moderate snow",75:"Heavy snow",77:"Snow grains",
  80:"Slight showers",81:"Moderate showers",82:"Violent showers",
  85:"Slight snow showers",86:"Heavy snow showers",95:"Thunderstorm",
  96:"Thunderstorm w/ hail",99:"Thunderstorm w/ hail"
};

const BEAUFORT = [
  [0.3,  "Calm"],
  [1.5,  "Light air"],
  [3.3,  "Light breeze"],
  [5.5,  "Gentle breeze"],
  [7.9,  "Moderate breeze"],
  [10.7, "Fresh breeze"],
  [13.8, "Strong breeze"],
  [17.1, "Near gale"],
  [20.7, "Gale"],
  [24.4, "Strong gale"],
  [28.4, "Storm"],
  [32.6, "Violent storm"],
  [Infinity, "Hurricane"]
];

const COMPASS_DIRS = ["N","NNE","NE","ENE","E","ESE","SE","SSE","S","SSW","SW","WSW","W","WNW","NW","NNW"];

// ==================
// STATE
// ==================
const state = {
  unit: "celsius",
  lightMode: localStorage.getItem("nimbusLight") === "1",
  firstVisit: !localStorage.getItem("nimbusVisited"),
  active: { type: "city", cityName: "New Delhi" },
  favorites: JSON.parse(localStorage.getItem("nimbusFavs") || "[]"),
  particles: [], animFrame: null,
  autocomplete: { items: [], idx: -1, timer: null },
  updatedAt: null, agoTimer: null,
  resizeDebounce: null
};

// ==================
// DOM REFS
// ==================
const $ = id => document.getElementById(id);
const dom = {
  form:         $("search-form"),
  input:        $("city-input"),
  acList:       $("autocomplete-list"),
  locBtn:       $("loc-btn"),
  status:       $("status-msg"),
  updatedAgo:   $("updated-ago"),
  locName:      $("loc-name"),
  locTime:      $("loc-time"),
  wxIcon:       $("wx-icon"),
  mainTemp:     $("main-temp"),
  wxDesc:       $("wx-desc"),
  feelsContext: $("feels-context"),
  feelsLike:    $("feels-like"),
  humidity:     $("humidity"),
  dewPoint:     $("dew-point"),
  precip:       $("precip"),
  rainBar:      $("rain-bar"),
  windBig:      $("wind-speed-big"),
  windDirLabel: $("wind-dir-label"),
  windDesc:     $("wind-desc"),
  beaufortBar:  $("beaufort-bar-marker"),
  sunrise:      $("sunrise-val"),
  sunset:       $("sunset-val"),
  uvVal:        $("uv-val"),
  visVal:       $("vis-val"),
  hourlyList:   $("hourly-list"),
  aqiNum:       $("aqi-num"),
  aqiStatus:    $("aqi-status"),
  aqiDesc:      $("aqi-desc"),
  aqiArc:       $("aqi-arc"),
  aqiMarker:    $("aqi-marker"),
  aqiComps:     $("aqi-comps"),
  forecastList: $("forecast-list"),
  saveBtn:      $("save-btn"),
  favOpenBtn:   $("fav-open-btn"),
  favSidebar:   $("fav-sidebar"),
  favOverlay:   $("fav-overlay"),
  closeFavBtn:  $("close-fav-btn"),
  favList:      $("fav-list"),
  particles:    $("weather-particles"),
  starsCanvas:  $("stars-canvas"),
  themeToggle:  $("theme-toggle-btn"),
  themeIconMoon:$("theme-icon-moon"),
  themeIconSun: $("theme-icon-sun"),
  unitBtns:     [...document.querySelectorAll(".unit-btn")],
  bnavBtns:     [...document.querySelectorAll(".bnav-btn")]
};

// ==================
// HELPERS
// ==================
function wxIcon(code, isDay=true) {
  if (code===0) return isDay ? "sun" : "moon";
  if ([1,2].includes(code)) return "partly";
  if (code===3) return "cloud";
  if ([45,48].includes(code)) return "fog";
  if ([51,53,55,56,57].includes(code)) return "drizzle";
  if ([61,63,65,66,67,80,81,82].includes(code)) return "rain";
  if ([71,73,75,77,85,86].includes(code)) return "snow";
  if ([95,96,99].includes(code)) return "storm";
  return "mix";
}

function wxTheme(code, isDay) {
  if (!isDay) return "theme-night";
  if ([95,96,99].includes(code)) return "theme-storm";
  if ([71,73,75,77,85,86].includes(code)) return "theme-frost";
  if ([51,53,55,56,57,61,63,65,66,67,80,81,82].includes(code)) return "theme-rain";
  if ([1,2,3,45,48].includes(code)) return "theme-cloud";
  return "theme-clear";
}

function fmtTemp(v) { return `${Math.round(v)}°${state.unit==="celsius"?"C":"F"}`; }
function fmtTime(iso) { return new Intl.DateTimeFormat("en-US",{timeStyle:"short"}).format(new Date(iso)); }
function fmtDateTime(iso) { return new Intl.DateTimeFormat("en-US",{dateStyle:"full",timeStyle:"short"}).format(new Date(iso)); }
function fmtHour(iso) {
  const d=new Date(iso), now=new Date();
  if (d.getDate()===now.getDate()&&d.getHours()===now.getHours()) return "Now";
  return new Intl.DateTimeFormat("en-US",{hour:"numeric"}).format(d);
}
function fmtDay(iso,idx) {
  const d=new Date(iso);
  return {
    day: idx===0?"Today":new Intl.DateTimeFormat("en-US",{weekday:"short"}).format(d),
    date: new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric"}).format(d)
  };
}
function fmtLoc(p) {
  if (!p) return "Unknown";
  const seen=new Set();
  return [p.name,p.admin1,p.country].filter(v=>{
    if (!v) return false; const k=v.trim().toLowerCase();
    if (seen.has(k)) return false; seen.add(k); return true;
  }).join(", ");
}

function aqiLevel(v) {
  if (v<=50)  return {label:"Good",                color:"#22c55e",desc:"Air quality is satisfactory, and air pollution poses little or no risk."};
  if (v<=100) return {label:"Moderate",             color:"#eab308",desc:"Air quality is acceptable. Some pollutants may concern sensitive groups."};
  if (v<=150) return {label:"Unhealthy for Sensitive",color:"#f97316",desc:"Sensitive groups may experience health effects."};
  if (v<=200) return {label:"Unhealthy",            color:"#ef4444",desc:"Everyone may begin to experience health effects."};
  if (v<=300) return {label:"Very Unhealthy",       color:"#a855f7",desc:"Health alert: everyone may experience serious health effects."};
  return       {label:"Hazardous",                  color:"#7c2d12",desc:"Health warning of emergency conditions."};
}

function uvLevel(v) {
  if (v<=2)  return {label:"Low",       color:"#22c55e"};
  if (v<=5)  return {label:"Moderate",  color:"#eab308"};
  if (v<=7)  return {label:"High",      color:"#f97316"};
  if (v<=10) return {label:"Very High", color:"#ef4444"};
  return      {label:"Extreme",         color:"#a855f7"};
}

function feelsContext(apparent, actual, unit) {
  const diff = apparent - actual;
  const t = apparent;
  const cold = unit==="celsius" ? 10 : 50;
  const hot  = unit==="celsius" ? 32 : 90;
  const warm = unit==="celsius" ? 22 : 72;
  if (t < cold) return {text:"❄ Feels cold", color:"#a8d8f0", bg:"rgba(168,216,240,0.1)"};
  if (t > hot)  return {text:"🌡 Feels oppressive", color:"#ef4444", bg:"rgba(239,68,68,0.1)"};
  if (t >= warm && t <= hot) return {text:"☀ Feels warm", color:"#f2a83b", bg:"rgba(242,168,59,0.1)"};
  if (diff <= -3) return {text:"💨 Feels cooler with wind", color:"#5b8fd4", bg:"rgba(91,143,212,0.1)"};
  if (diff >= 3)  return {text:"💧 Feels humid & heavy", color:"#9b7dd4", bg:"rgba(155,125,212,0.1)"};
  return {text:"✓ Feels comfortable", color:"#5ec98a", bg:"rgba(94,201,138,0.1)"};
}

function degToCompass(deg) {
  const idx = Math.round(deg/22.5) % 16;
  return COMPASS_DIRS[idx];
}

function windBeaufort(ms) {
  // Convert km/h to m/s for Beaufort scale
  const mps = ms / 3.6;
  for (const [limit, desc] of BEAUFORT) {
    if (mps < limit) return desc;
  }
  return "Hurricane";
}

function setStatus(msg, type="") {
  dom.status.textContent = msg||"";
  dom.status.className = "status-msg"+(type?" "+type:"");
}

function setLoading(on) {
  document.body.classList.toggle("loading", on);
  dom.form.querySelector('[type="submit"]').disabled = on;
  dom.locBtn.disabled = on;
  dom.input.disabled = on;
  dom.unitBtns.forEach(b=>b.disabled=on);
}

// ==================
// CACHE
// ==================
function cacheKey(lat, lon, unit) { return `nimbus_wx_${lat.toFixed(3)}_${lon.toFixed(3)}_${unit}`; }
function cacheGet(key) {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const {data, ts} = JSON.parse(raw);
    if (Date.now()-ts > CACHE_TTL) { sessionStorage.removeItem(key); return null; }
    return data;
  } catch { return null; }
}
function cacheSet(key, data) {
  try { sessionStorage.setItem(key, JSON.stringify({data, ts:Date.now()})); } catch {}
}

// ==================
// LAST UPDATED COUNTDOWN
// ==================
function startAgoTimer() {
  clearInterval(state.agoTimer);
  state.agoTimer = setInterval(() => {
    if (!state.updatedAt) return;
    const secs = Math.floor((Date.now()-state.updatedAt)/1000);
    if (secs < 60) dom.updatedAgo.textContent = `Updated just now`;
    else if (secs < 3600) dom.updatedAgo.textContent = `Updated ${Math.floor(secs/60)}m ago`;
    else dom.updatedAgo.textContent = `Updated ${Math.floor(secs/3600)}h ago`;
  }, 15000);
}

// ==================
// COUNT-UP ANIMATION
// ==================
function animateCountUp(el, targetText) {
  const match = targetText.match(/^(-?\d+)/);
  if (!match) { el.textContent = targetText; return; }
  const target = parseInt(match[1]);
  const suffix = targetText.slice(match[1].length);
  const prevText = el.textContent;
  const prevMatch = prevText.match(/^(-?\d+)/);
  let current = prevMatch ? parseInt(prevMatch[1]) : target - 5;
  const step = target > current ? 1 : -1;
  const totalSteps = Math.min(Math.abs(target-current), 12);
  const stepSize = Math.ceil(Math.abs(target-current)/totalSteps) * step;
  let frame = 0;
  const interval = setInterval(() => {
    current += stepSize;
    if ((step>0 && current>=target)||(step<0 && current<=target)) {
      el.textContent = target + suffix; clearInterval(interval); return;
    }
    el.textContent = current + suffix;
    frame++;
    if (frame > 20) { el.textContent = target + suffix; clearInterval(interval); }
  }, 35);
}

// ==================
// FETCH
// ==================
async function fetchJson(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(()=>ctrl.abort(), 12000);
  try {
    const r = await fetch(url,{signal:ctrl.signal});
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally { clearTimeout(timer); }
}

// ==================
// STARS CANVAS
// ==================
function initStars() {
  const canvas = dom.starsCanvas;
  let debounce;
  function drawStars() {
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0,0,canvas.width,canvas.height);
    const count = Math.floor(canvas.width*canvas.height/3000);
    for (let i=0;i<count;i++) {
      ctx.beginPath();
      ctx.arc(Math.random()*canvas.width, Math.random()*canvas.height, Math.random()*1.2+0.2, 0, Math.PI*2);
      ctx.fillStyle = `rgba(255,255,255,${Math.random()*0.6+0.1})`;
      ctx.fill();
    }
  }
  function resize() {
    clearTimeout(debounce);
    debounce = setTimeout(()=>{ canvas.width=window.innerWidth; canvas.height=window.innerHeight; drawStars(); }, 200);
  }
  window.addEventListener("resize", resize);
  canvas.width=window.innerWidth; canvas.height=window.innerHeight; drawStars();
}

// ==================
// PARTICLES
// ==================
class WxParticle {
  constructor(canvas, type) { this.canvas=canvas; this.type=type; this.reset(); }
  reset() {
    this.x=Math.random()*this.canvas.width;
    this.y=-10-Math.random()*this.canvas.height;
    this.speed=this.type==="snow"?Math.random()*1.2+0.5:Math.random()*4+2;
    this.size=this.type==="snow"?Math.random()*3+2:Math.random()*1.2+0.5;
    this.opacity=Math.random()*0.5+0.3;
    this.drift=this.type==="snow"?(Math.random()-0.5)*0.5:0;
    this.len=this.type==="rain"?Math.random()*12+8:0;
  }
  update() {
    this.y+=this.speed; this.x+=this.drift;
    if (this.y>this.canvas.height+20) this.reset();
    if (this.x<-10||this.x>this.canvas.width+10) this.x=Math.random()*this.canvas.width;
  }
  draw(ctx) {
    if (this.type==="rain") {
      ctx.beginPath(); ctx.moveTo(this.x,this.y); ctx.lineTo(this.x-this.drift*4,this.y+this.len);
      ctx.strokeStyle=`rgba(150,190,255,${this.opacity})`; ctx.lineWidth=this.size; ctx.stroke();
    } else {
      ctx.beginPath(); ctx.arc(this.x,this.y,this.size,0,Math.PI*2);
      ctx.fillStyle=`rgba(200,220,255,${this.opacity})`; ctx.fill();
    }
  }
}

function startParticles(code) {
  const canvas=dom.particles, ctx=canvas.getContext("2d");
  state.particles=[];
  if (state.animFrame) { cancelAnimationFrame(state.animFrame); state.animFrame=null; }
  let type=null, count=0;
  if ([61,63,65,66,67,80,81,82].includes(code)) { type="rain"; count=120; }
  else if ([71,73,75,77,85,86].includes(code)) { type="snow"; count=80; }
  else if ([95,96,99].includes(code)) { type="rain"; count=160; }
  else if ([51,53,55,56,57].includes(code)) { type="rain"; count=60; }
  if (!type) { canvas.classList.remove("active"); return; }
  canvas.width=window.innerWidth; canvas.height=window.innerHeight;
  for (let i=0;i<count;i++) state.particles.push(new WxParticle(canvas,type));
  canvas.classList.add("active");
  function animate() {
    ctx.clearRect(0,0,canvas.width,canvas.height);
    state.particles.forEach(p=>{p.update();p.draw(ctx);});
    state.animFrame=requestAnimationFrame(animate);
  }
  animate();
}

window.addEventListener("resize", ()=>{
  clearTimeout(state.resizeDebounce);
  state.resizeDebounce = setTimeout(()=>{
    if (state.particles.length) { dom.particles.width=window.innerWidth; dom.particles.height=window.innerHeight; }
    drawTempTrend._cached && drawTempTrend._cached();
    drawCompass._cached && drawCompass._cached();
  }, 200);
});

// ==================
// WIND COMPASS
// ==================
function drawCompass(speedKmh, dirDeg) {
  drawCompass._cached = ()=>drawCompass(speedKmh, dirDeg);
  const canvas = $("compass-canvas");
  if (!canvas) return;
  const dpr = window.devicePixelRatio||1;
  // Read the CSS-rendered size (handles mobile 140px vs desktop 130px)
  const rect = canvas.getBoundingClientRect();
  const SIZE = rect.width || 130;
  canvas.width = SIZE*dpr; canvas.height = SIZE*dpr;
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  const cx=SIZE/2, cy=SIZE/2, R=SIZE/2-5;
  const isLight = document.body.classList.contains("light-theme");
  const ringColor = isLight ? "rgba(0,0,0,0.08)" : "rgba(255,255,255,0.07)";
  const tickColor = isLight ? "rgba(0,0,0,0.2)"  : "rgba(255,255,255,0.18)";
  const cardinalColor = isLight ? "rgba(0,0,0,0.5)" : "rgba(255,255,255,0.5)";

  // Outer ring
  ctx.beginPath(); ctx.arc(cx,cy,R,0,Math.PI*2);
  ctx.strokeStyle=ringColor; ctx.lineWidth=1.5; ctx.stroke();

  // Inner ring (subtle)
  ctx.beginPath(); ctx.arc(cx,cy,R*0.65,0,Math.PI*2);
  ctx.strokeStyle=isLight?"rgba(0,0,0,0.04)":"rgba(255,255,255,0.04)"; ctx.lineWidth=1; ctx.stroke();

  // Tick marks
  for (let i=0;i<36;i++) {
    const a=(i*10-90)*Math.PI/180;
    const isCard=(i%9===0), len=isCard?9:5, r1=R-(isCard?0:2);
    ctx.beginPath();
    ctx.moveTo(cx+r1*Math.cos(a), cy+r1*Math.sin(a));
    ctx.lineTo(cx+(r1-len)*Math.cos(a), cy+(r1-len)*Math.sin(a));
    ctx.strokeStyle=isCard?cardinalColor:tickColor; ctx.lineWidth=isCard?1.5:0.8; ctx.stroke();
  }

  // Cardinal labels — scale font with SIZE
  const fontSize = Math.round(SIZE*0.075);
  ctx.font=`bold ${fontSize}px 'JetBrains Mono', monospace`;
  ctx.textAlign="center"; ctx.textBaseline="middle";
  ["N","E","S","W"].forEach((c,i)=>{
    const a=(i*90-90)*Math.PI/180, r2=R-fontSize-6;
    ctx.fillStyle=c==="N"?"#f2a83b":cardinalColor;
    ctx.fillText(c, cx+r2*Math.cos(a), cy+r2*Math.sin(a));
  });

  // Arrow
  const arrowAngle=(dirDeg-90)*Math.PI/180;
  const arrowLen=R*0.58;

  // Tail
  ctx.beginPath();
  ctx.moveTo(cx,cy);
  ctx.lineTo(cx-arrowLen*0.45*Math.cos(arrowAngle), cy-arrowLen*0.45*Math.sin(arrowAngle));
  ctx.strokeStyle="rgba(91,143,212,0.35)"; ctx.lineWidth=2.5; ctx.lineCap="round"; ctx.stroke();

  // Head
  ctx.beginPath();
  ctx.moveTo(cx,cy);
  ctx.lineTo(cx+arrowLen*Math.cos(arrowAngle), cy+arrowLen*Math.sin(arrowAngle));
  const grd=ctx.createLinearGradient(cx,cy,cx+arrowLen*Math.cos(arrowAngle),cy+arrowLen*Math.sin(arrowAngle));
  grd.addColorStop(0,"rgba(242,168,59,0.3)"); grd.addColorStop(1,"#f2a83b");
  ctx.strokeStyle=grd; ctx.lineWidth=3; ctx.lineCap="round"; ctx.stroke();

  // Arrowhead
  const tipX=cx+arrowLen*Math.cos(arrowAngle);
  const tipY=cy+arrowLen*Math.sin(arrowAngle);
  const perp=arrowAngle+Math.PI/2;
  const hs=Math.round(SIZE*0.035); // half-width of arrowhead
  ctx.beginPath();
  ctx.moveTo(tipX,tipY);
  ctx.lineTo(tipX-hs*2*Math.cos(arrowAngle)+hs*Math.cos(perp), tipY-hs*2*Math.sin(arrowAngle)+hs*Math.sin(perp));
  ctx.lineTo(tipX-hs*2*Math.cos(arrowAngle)-hs*Math.cos(perp), tipY-hs*2*Math.sin(arrowAngle)-hs*Math.sin(perp));
  ctx.closePath(); ctx.fillStyle="#f2a83b"; ctx.fill();

  // Center dot
  ctx.beginPath(); ctx.arc(cx,cy,SIZE*0.04,0,Math.PI*2);
  ctx.fillStyle=isLight?"rgba(0,0,0,0.25)":"rgba(255,255,255,0.25)"; ctx.fill();
  // Center inner
  ctx.beginPath(); ctx.arc(cx,cy,SIZE*0.02,0,Math.PI*2);
  ctx.fillStyle=isLight?"rgba(0,0,0,0.6)":"rgba(255,255,255,0.6)"; ctx.fill();
}

// ==================
// TEMPERATURE TREND CHART
// ==================
function drawTempTrend(hourlyTimes, hourlyTemps, sunrise, sunset) {
  drawTempTrend._cached = ()=>drawTempTrend(hourlyTimes, hourlyTemps, sunrise, sunset);
  const canvas = $("temp-trend-canvas");
  if (!canvas) return;
  const dpr = window.devicePixelRatio||1;
  const W=canvas.offsetWidth*dpr||600, H=110*dpr;
  canvas.width=W; canvas.height=H;
  const ctx=canvas.getContext("2d");
  ctx.scale(dpr,dpr);
  const w=W/dpr, h=H/dpr;
  ctx.clearRect(0,0,w,h);

  const now=new Date();
  const todayStart=new Date(now); todayStart.setHours(0,0,0,0);
  const todayEnd=new Date(now); todayEnd.setHours(23,59,59,999);
  const todayData=[];
  for (let i=0;i<hourlyTimes.length;i++) {
    const t=new Date(hourlyTimes[i]);
    if (t>=todayStart&&t<=todayEnd) todayData.push({t,temp:hourlyTemps[i]});
  }
  if (todayData.length<2) return;

  const temps=todayData.map(d=>d.temp);
  const minT=Math.min(...temps), maxT=Math.max(...temps);
  const range=maxT-minT||1;
  const pad={top:18,bottom:24,left:6,right:6};
  const cw=w-pad.left-pad.right, ch=h-pad.top-pad.bottom;
  const xOf=i=>pad.left+(i/(todayData.length-1))*cw;
  const yOf=t=>pad.top+(1-(t-minT)/range)*ch;

  // Day/night shading
  const sr=new Date(sunrise), ss=new Date(sunset);
  const xSr=pad.left+((sr-todayStart)/(24*3600000))*cw;
  const xSs=pad.left+((ss-todayStart)/(24*3600000))*cw;
  ctx.fillStyle="rgba(0,0,0,0.1)";
  ctx.fillRect(pad.left,pad.top,Math.max(0,xSr-pad.left),ch);
  const dg=ctx.createLinearGradient(xSr,0,xSs,0);
  dg.addColorStop(0,"rgba(242,168,59,0.05)"); dg.addColorStop(0.5,"rgba(242,168,59,0.1)"); dg.addColorStop(1,"rgba(242,168,59,0.04)");
  ctx.fillStyle=dg; ctx.fillRect(xSr,pad.top,Math.max(0,xSs-xSr),ch);
  ctx.fillStyle="rgba(0,0,0,0.1)";
  ctx.fillRect(xSs,pad.top,Math.max(0,pad.left+cw-xSs),ch);

  // Guide lines
  ctx.strokeStyle="rgba(255,255,255,0.04)"; ctx.lineWidth=1;
  for (let i=0;i<=3;i++) { const y=pad.top+(i/3)*ch; ctx.beginPath(); ctx.moveTo(pad.left,y); ctx.lineTo(pad.left+cw,y); ctx.stroke(); }

  const pts=todayData.map((d,i)=>({x:xOf(i),y:yOf(d.temp)}));

  // Fill area
  const ag=ctx.createLinearGradient(0,pad.top,0,h);
  ag.addColorStop(0,"rgba(242,168,59,0.2)"); ag.addColorStop(1,"rgba(242,168,59,0)");
  ctx.beginPath(); ctx.moveTo(pts[0].x,h-pad.bottom); ctx.lineTo(pts[0].x,pts[0].y);
  for (let i=1;i<pts.length;i++) { const cpx=(pts[i-1].x+pts[i].x)/2; ctx.bezierCurveTo(cpx,pts[i-1].y,cpx,pts[i].y,pts[i].x,pts[i].y); }
  ctx.lineTo(pts[pts.length-1].x,h-pad.bottom); ctx.closePath(); ctx.fillStyle=ag; ctx.fill();

  // Line
  const lg=ctx.createLinearGradient(0,0,w,0);
  lg.addColorStop(0,"rgba(91,143,212,0.8)"); lg.addColorStop(0.5,"rgba(242,168,59,1)"); lg.addColorStop(1,"rgba(255,120,80,0.8)");
  ctx.beginPath(); ctx.moveTo(pts[0].x,pts[0].y);
  for (let i=1;i<pts.length;i++) { const cpx=(pts[i-1].x+pts[i].x)/2; ctx.bezierCurveTo(cpx,pts[i-1].y,cpx,pts[i].y,pts[i].x,pts[i].y); }
  ctx.strokeStyle=lg; ctx.lineWidth=2.5; ctx.lineJoin="round"; ctx.lineCap="round"; ctx.stroke();

  // Labels
  const isLight=document.body.classList.contains("light-theme");
  const tc=isLight?"rgba(0,0,0,":"rgba(255,255,255,";
  ctx.font=`9px 'JetBrains Mono', monospace`; ctx.textAlign="center";
  ctx.fillStyle=tc+"0.3)";
  todayData.forEach((d,i)=>{
    if (d.t.getHours()%6===0) {
      const h2=d.t.getHours();
      const lbl=h2===0?"12A":h2===12?"12P":h2<12?`${h2}A`:`${h2-12}P`;
      ctx.fillText(lbl,xOf(i),h-pad.bottom+13);
    }
  });
  const maxIdx=temps.indexOf(maxT), minIdx=temps.indexOf(minT);
  ctx.font=`bold 9px 'JetBrains Mono', monospace`;
  ctx.fillStyle="rgba(242,168,59,0.9)"; ctx.fillText(`${Math.round(maxT)}°`,pts[maxIdx].x,pts[maxIdx].y-5);
  ctx.fillStyle="rgba(91,143,212,0.9)"; ctx.fillText(`${Math.round(minT)}°`,pts[minIdx].x,pts[minIdx].y+12);

  // Now marker
  const nowFrac=(now-todayStart)/(24*3600000);
  const nowX=pad.left+nowFrac*cw;
  const marker=$("trend-now-marker");
  if (marker) marker.style.left=`${(nowX/w)*100}%`;
}

// ==================
// API
// ==================
async function geoSearch(name) {
  const p=new URLSearchParams({name,count:"1",language:"en",format:"json"});
  const d=await fetchJson(`${GEO_URL}?${p}`);
  if (!d.results?.length) throw new Error("City not found. Try a more specific name.");
  return d.results[0];
}

async function geoSuggest(query) {
  if (query.length<2) return [];
  const p=new URLSearchParams({name:query,count:"5",language:"en",format:"json"});
  try { const d=await fetchJson(`${GEO_URL}?${p}`); return d.results||[]; } catch { return []; }
}

async function reverseGeo(lat, lon) {
  const p=new URLSearchParams({latitude:lat,longitude:lon,localityLanguage:"en"});
  try {
    const d=await fetchJson(`${REV_URL}?${p}`);
    const name=d.city||d.locality||d.principalSubdivision||null;
    if (!name) return null;
    return {name,admin1:d.principalSubdivision||"",country:String(d.countryName||"").replace(/\s*\(the\)$/i,"")};
  } catch { return null; }
}

async function fetchWeather(lat, lon) {
  const key=cacheKey(lat,lon,state.unit);
  const cached=cacheGet(key);
  if (cached) return cached;
  const p=new URLSearchParams({
    latitude:lat, longitude:lon,
    current:["temperature_2m","apparent_temperature","relative_humidity_2m","dew_point_2m","precipitation","weather_code","wind_speed_10m","wind_direction_10m","is_day"].join(","),
    hourly:["temperature_2m","weather_code","precipitation_probability"].join(","),
    daily:["weather_code","temperature_2m_max","temperature_2m_min","precipitation_probability_max","sunrise","sunset","uv_index_max"].join(","),
    timezone:"auto", forecast_days:"7",
    temperature_unit:state.unit, wind_speed_unit:"kmh"
  });
  const d=await fetchJson(`${WX_URL}?${p}`);
  if (!d.current||!d.daily) throw new Error("Weather data unavailable.");
  cacheSet(key,d);
  return d;
}

async function fetchAQI(lat, lon) {
  const p=new URLSearchParams({latitude:lat,longitude:lon,current:["pm10","pm2_5","carbon_monoxide","nitrogen_dioxide","ozone","us_aqi"].join(","),timezone:"auto"});
  try { return await fetchJson(`${AQI_URL}?${p}`); } catch { return null; }
}

// ==================
// RENDER
// ==================
function applyTheme(code, isDay) {
  const themes=["theme-clear","theme-cloud","theme-rain","theme-frost","theme-storm","theme-night"];
  document.body.classList.remove(...themes);
  document.body.classList.add(wxTheme(code,isDay));
  startParticles(code);
}

function renderCurrent(wx, label) {
  const c=wx.current;
  const code=c.weather_code, isDay=!!c.is_day;
  applyTheme(code,isDay);

  dom.locName.textContent=label;
  dom.locTime.textContent="Updated "+fmtDateTime(c.time);

  const icon=wxIcon(code,isDay);
  dom.wxIcon.innerHTML=`<div class="icon-glow"></div><svg viewBox="0 0 48 48" width="80" height="80"><use href="#wxicon-${icon}"/></svg>`;

  // Count-up temperature animation
  const newTemp=fmtTemp(c.temperature_2m);
  animateCountUp(dom.mainTemp, newTemp);
  dom.wxDesc.textContent=WX_DESC[code]||"Unknown";

  // Feels-like context badge
  const fc=feelsContext(c.apparent_temperature, c.temperature_2m, state.unit);
  dom.feelsContext.innerHTML=`<span class="feels-badge" style="color:${fc.color};border-color:${fc.color};background:${fc.bg}">${fc.text}</span>`;

  dom.feelsLike.textContent=fmtTemp(c.apparent_temperature);
  dom.humidity.textContent=`${Math.round(c.relative_humidity_2m)}%`;
  dom.dewPoint.textContent=fmtTemp(c.dew_point_2m);

  const precip=Number(c.precipitation||0);
  dom.precip.textContent=`${precip.toFixed(1)} mm`;
  // Rain intensity bar: 5mm = 100%
  const rainPct=Math.min(100, (precip/5)*100);
  dom.rainBar.style.width=`${rainPct}%`;

  // Wind compass + stats
  const wspeed = Math.round(c.wind_speed_10m);
  const wdir   = Math.round(c.wind_direction_10m || 0);
  const wdesc  = windBeaufort(c.wind_speed_10m);

  dom.windBig.textContent      = wspeed;
  dom.windDirLabel.textContent = `${degToCompass(wdir)} — ${wdir}°`;
  dom.windDesc.textContent     = wdesc;

  // Beaufort bar: 0 km/h = 0%, ~120 km/h (hurricane) = 100%
  const beaufortPct = Math.min(100, (c.wind_speed_10m / 120) * 100);
  if (dom.beaufortBar) dom.beaufortBar.style.left = `${beaufortPct}%`;

  requestAnimationFrame(() => drawCompass(wspeed, wdir));
  state.updatedAt=Date.now();
  dom.updatedAgo.textContent="Updated just now";
  startAgoTimer();
}

function renderSunMoon(wx) {
  const d=wx.daily;
  dom.sunrise.textContent=fmtTime(d.sunrise[0]);
  dom.sunset.textContent=fmtTime(d.sunset[0]);
  const uv=Math.round(d.uv_index_max[0]);
  const ul=uvLevel(uv);
  dom.uvVal.textContent=`${uv} — ${ul.label}`;
  dom.uvVal.style.color=ul.color;
  dom.visVal.textContent="10 km";
  drawTempTrend(wx.hourly.time, wx.hourly.temperature_2m, d.sunrise[0], d.sunset[0]);
}

function renderHourly(wx) {
  const {hourly}=wx;
  const now=new Date();
  let ci=0;
  for (let i=0;i<hourly.time.length;i++) {
    if (new Date(hourly.time[i])<=now) ci=i; else break;
  }
  const start=Math.max(0,ci-2);
  dom.hourlyList.innerHTML="";
  for (let i=0;i<5;i++) {
    const idx=start+i; if (idx>=hourly.time.length) break;
    const isCurr=idx===ci;
    const icon=wxIcon(hourly.weather_code[idx],true);
    const rain=hourly.precipitation_probability[idx]||0;
    const card=document.createElement("article");
    card.className="hourly-card"+(isCurr?" current":"");
    card.style.animationDelay=`${i*80}ms`;
    card.innerHTML=`
      <div class="hourly-time">${fmtHour(hourly.time[idx])}</div>
      <div class="hourly-icon"><svg viewBox="0 0 48 48" width="38" height="38"><use href="#wxicon-${icon}"/></svg></div>
      <div class="hourly-temp">${fmtTemp(hourly.temperature_2m[idx])}</div>
      <div class="hourly-rain">
        <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>
        ${rain}%
      </div>`;
    dom.hourlyList.appendChild(card);
  }
}

function renderForecast(wx) {
  const {daily}=wx;
  dom.forecastList.innerHTML="";

  // Find week-wide min/max for relative bars
  const weekMax=Math.max(...daily.temperature_2m_max);
  const weekMin=Math.min(...daily.temperature_2m_min);
  const weekRange=weekMax-weekMin||1;

  for (let i=0;i<daily.time.length;i++) {
    const {day,date}=fmtDay(daily.time[i],i);
    const icon=wxIcon(daily.weather_code[i],true);
    const rain=daily.precipitation_probability_max[i]||0;
    const hi=daily.temperature_2m_max[i], lo=daily.temperature_2m_min[i];
    // Range bar: position within week's total range
    const barLeft=((lo-weekMin)/weekRange)*100;
    const barWidth=((hi-lo)/weekRange)*100;
    const el=document.createElement("article");
    el.className="forecast-card";
    el.style.animationDelay=`${i*60}ms`;
    el.innerHTML=`
      <div class="forecast-day">${day}</div>
      <div class="forecast-date">${date}</div>
      <div class="forecast-icon"><svg viewBox="0 0 48 48" width="40" height="40"><use href="#wxicon-${icon}"/></svg></div>
      <div class="forecast-temps">${fmtTemp(hi)} <span class="low">/ ${fmtTemp(lo)}</span></div>
      <div class="forecast-range-bar"><div class="forecast-range-fill" style="margin-left:${barLeft}%;width:${barWidth}%"></div></div>
      <div class="forecast-rain">💧 ${rain}%</div>`;
    dom.forecastList.appendChild(el);
  }
}

function renderAQI(aqi) {
  if (!aqi?.current) {
    dom.aqiNum.textContent="N/A"; dom.aqiStatus.textContent="Unavailable";
    dom.aqiDesc.textContent="Air quality data not available for this location.";
    dom.aqiComps.innerHTML=""; return;
  }
  const c=aqi.current;
  const val=Math.round(c.us_aqi||0);
  const lvl=aqiLevel(val);
  dom.aqiNum.textContent=val;
  dom.aqiStatus.textContent=lvl.label; dom.aqiStatus.style.color=lvl.color;
  dom.aqiDesc.textContent=lvl.desc;
  const pct=Math.min(val/300,1);
  dom.aqiArc.style.strokeDashoffset=264-pct*264; dom.aqiArc.style.stroke=lvl.color;
  dom.aqiMarker.style.left=`${pct*100}%`;
  const comps=[
    {n:"PM2.5",v:c.pm2_5?.toFixed(1)||"—"},
    {n:"PM10", v:c.pm10?.toFixed(1)||"—"},
    {n:"O₃",   v:c.ozone?.toFixed(1)||"—"},
    {n:"NO₂",  v:c.nitrogen_dioxide?.toFixed(1)||"—"},
    {n:"CO",   v:c.carbon_monoxide?.toFixed(0)||"—"}
  ];
  dom.aqiComps.innerHTML=comps.map(({n,v})=>`<div class="aqi-comp"><div class="aqi-comp-name">${n}</div><div class="aqi-comp-val">${v}</div></div>`).join("");
}

// ==================
// FULL WEATHER LOAD
// ==================
async function loadWeather(lat, lon, label, meta={}) {
  setLoading(true); setStatus("Loading weather…");
  try {
    const [wx,aqi]=await Promise.all([fetchWeather(lat,lon), fetchAQI(lat,lon)]);
    renderCurrent(wx,label);
    renderSunMoon(wx);
    renderHourly(wx);
    renderForecast(wx);
    renderAQI(aqi);
    state.active={type:"coords",lat,lon,label,...meta};
    updateSaveBtn(checkSaved());
    setStatus(`Now showing ${label}`,"success");
  } catch(e) {
    setStatus(e.message||"Something went wrong.","error");
  } finally { setLoading(false); }
}

async function loadByCity(name) {
  setLoading(true); setStatus(`Searching for ${name}…`);
  try {
    const city=await geoSearch(name);
    const label=fmtLoc(city);
    await loadWeather(city.latitude,city.longitude,label,{name:city.name,admin1:city.admin1,country:city.country});
  } catch(e) { setStatus(e.message||"Something went wrong.","error"); setLoading(false); }
}

async function tryGeolocate() {
  if (!navigator.geolocation) return false;
  try {
    const pos=await new Promise((res,rej)=>navigator.geolocation.getCurrentPosition(res,rej,{enableHighAccuracy:false,timeout:8000,maximumAge:300000}));
    const {latitude:lat,longitude:lon}=pos.coords;
    const place=await reverseGeo(lat,lon);
    const label=place?fmtLoc(place):"Your Location";
    await loadWeather(lat,lon,label,place||{});
    return true;
  } catch { return false; }
}

// ==================
// AUTOCOMPLETE
// ==================
function renderAC(results) {
  if (!results.length) { dom.acList.classList.remove("open"); return; }
  state.autocomplete.items=results; state.autocomplete.idx=-1;
  dom.acList.innerHTML=results.map((c,i)=>`
    <div class="autocomplete-item" data-i="${i}">
      <div class="autocomplete-item-name">${c.name}</div>
      <div class="autocomplete-item-sub">${[c.admin1,c.country].filter(Boolean).join(", ")}</div>
    </div>`).join("");
  dom.acList.classList.add("open");
  dom.acList.querySelectorAll(".autocomplete-item").forEach(el=>{
    el.addEventListener("click",()=>selectAC(+el.dataset.i));
  });
}

function selectAC(i) {
  const c=state.autocomplete.items[i]; if (!c) return;
  dom.input.value=fmtLoc(c); dom.acList.classList.remove("open");
  loadWeather(c.latitude,c.longitude,fmtLoc(c),{name:c.name,admin1:c.admin1,country:c.country});
}

function navAC(dir) {
  const items=dom.acList.querySelectorAll(".autocomplete-item"); if (!items.length) return;
  items[state.autocomplete.idx]?.classList.remove("highlighted");
  if (dir==="down") state.autocomplete.idx=Math.min(state.autocomplete.idx+1,items.length-1);
  else state.autocomplete.idx=Math.max(state.autocomplete.idx-1,-1);
  if (state.autocomplete.idx>=0) items[state.autocomplete.idx].classList.add("highlighted");
}

// ==================
// FAVORITES
// ==================
function saveFavs() { localStorage.setItem("nimbusFavs",JSON.stringify(state.favorites)); }
function checkSaved() { if (!state.active.name) return false; return state.favorites.some(f=>f.name===state.active.name&&f.country===state.active.country); }
function updateSaveBtn(saved) { dom.saveBtn.classList.toggle("saved",saved); }
function addFav() {
  if (!state.active.name) return;
  const loc={name:state.active.name,admin1:state.active.admin1||"",country:state.active.country||"",lat:state.active.lat,lon:state.active.lon};
  if (!state.favorites.some(f=>f.name===loc.name&&f.country===loc.country)) {
    state.favorites.unshift(loc); saveFavs(); renderFavList(); updateSaveBtn(true);
    setStatus(`${loc.name} saved.`,"success");
  } else { setStatus(`${loc.name} already saved.`); }
}
function removeFav(i) {
  const [rem]=state.favorites.splice(i,1); saveFavs(); renderFavList();
  if (rem&&state.active.name===rem.name) updateSaveBtn(false);
  setStatus(`${rem?.name||"Location"} removed.`);
}
function renderFavList() {
  if (!state.favorites.length) {
    dom.favList.innerHTML=`<div class="fav-empty">No saved places yet.<br>Search for a city and click the bookmark to save it.</div>`;
    return;
  }
  dom.favList.innerHTML=state.favorites.map((f,i)=>`
    <div class="fav-item" data-i="${i}">
      <div class="fav-pin">📍</div>
      <div class="fav-info">
        <div class="fav-name">${f.name}</div>
        <div class="fav-loc">${[f.admin1,f.country].filter(Boolean).join(", ")}</div>
      </div>
      <button class="fav-remove" data-i="${i}" aria-label="Remove">
        <svg viewBox="0 0 24 24" width="16" height="16"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
      </button>
    </div>`).join("");
  dom.favList.querySelectorAll(".fav-item").forEach(el=>{
    el.querySelector(".fav-remove").addEventListener("click",e=>{e.stopPropagation(); removeFav(+e.currentTarget.dataset.i);});
    el.addEventListener("click",()=>{
      const f=state.favorites[+el.dataset.i]; if (!f) return;
      closeFav(); loadWeather(f.lat,f.lon,fmtLoc(f),{name:f.name,admin1:f.admin1,country:f.country});
    });
  });
}
function openFav() { dom.favSidebar.classList.add("open"); dom.favOverlay.classList.add("open"); dom.favSidebar.setAttribute("aria-hidden","false"); }
function closeFav() { dom.favSidebar.classList.remove("open"); dom.favOverlay.classList.remove("open"); dom.favSidebar.setAttribute("aria-hidden","true"); }

// ==================
// THEME
// ==================
function applyLightMode(on) {
  document.body.classList.toggle("light-theme",on);
  if (dom.themeIconMoon) dom.themeIconMoon.style.display=on?"none":"block";
  if (dom.themeIconSun)  dom.themeIconSun.style.display=on?"block":"none";
}

// ==================
// EVENTS
// ==================
dom.form.addEventListener("submit",e=>{
  e.preventDefault();
  const v=dom.input.value.trim();
  if (!v) { setStatus("Enter a city name.","error"); return; }
  dom.acList.classList.remove("open");
  loadByCity(v);
});

dom.input.addEventListener("input",e=>{
  clearTimeout(state.autocomplete.timer);
  const q=e.target.value.trim();
  if (q.length<2) { dom.acList.classList.remove("open"); return; }
  state.autocomplete.timer=setTimeout(async()=>{const r=await geoSuggest(q); renderAC(r);},280);
});

dom.input.addEventListener("keydown",e=>{
  if (!dom.acList.classList.contains("open")) return;
  if (e.key==="ArrowDown") { e.preventDefault(); navAC("down"); }
  else if (e.key==="ArrowUp") { e.preventDefault(); navAC("up"); }
  else if (e.key==="Enter"&&state.autocomplete.idx>=0) { e.preventDefault(); selectAC(state.autocomplete.idx); }
  else if (e.key==="Escape") dom.acList.classList.remove("open");
});

// Press "/" to focus search
document.addEventListener("keydown",e=>{
  if (e.key==="/"&&document.activeElement!==dom.input&&e.target.tagName!=="INPUT") {
    e.preventDefault(); dom.input.focus(); dom.input.select();
  }
});

document.addEventListener("click",e=>{
  if (!e.target.closest(".search-input-wrap")) dom.acList.classList.remove("open");
});

dom.locBtn.addEventListener("click",async()=>{
  if (!navigator.geolocation) { setStatus("Geolocation not supported.","error"); return; }
  setLoading(true); setStatus("Getting location…");
  try {
    const pos=await new Promise((res,rej)=>navigator.geolocation.getCurrentPosition(res,rej,{enableHighAccuracy:true,timeout:12000}));
    const {latitude:lat,longitude:lon}=pos.coords;
    const place=await reverseGeo(lat,lon);
    await loadWeather(lat,lon,place?fmtLoc(place):"Your Location",place||{});
  } catch { setStatus("Location access failed. Please allow permission.","error"); setLoading(false); }
});

dom.unitBtns.forEach(btn=>{
  btn.addEventListener("click",async()=>{
    const u=btn.dataset.unit; if (u===state.unit) return;
    state.unit=u;
    dom.unitBtns.forEach(b=>{b.classList.toggle("active",b.dataset.unit===u);b.setAttribute("aria-pressed",String(b.dataset.unit===u));});
    if (state.active.lat) await loadWeather(state.active.lat,state.active.lon,state.active.label||state.active.cityName||"—",state.active);
  });
});

dom.saveBtn.addEventListener("click",addFav);
dom.favOpenBtn.addEventListener("click",openFav);
dom.closeFavBtn.addEventListener("click",closeFav);
dom.favOverlay.addEventListener("click",closeFav);

// Mobile bottom nav
const favOpenMobile=$("fav-open-btn-mobile");
if (favOpenMobile) favOpenMobile.addEventListener("click",openFav);

dom.bnavBtns.forEach(btn=>{
  btn.addEventListener("click",()=>{
    if (btn.id==="fav-open-btn-mobile") return;
    dom.bnavBtns.forEach(b=>b.classList.remove("active"));
    btn.classList.add("active");
    const target=btn.dataset.scroll;
    if (target) {
      const el=document.querySelector("."+target);
      if (el) el.scrollIntoView({behavior:"smooth",block:"start"});
    }
  });
});

dom.themeToggle?.addEventListener("click",()=>{
  state.lightMode=!state.lightMode;
  localStorage.setItem("nimbusLight",state.lightMode?"1":"0");
  applyLightMode(state.lightMode);
  // Redraw canvases with new color scheme
  drawCompass._cached?.();
  drawTempTrend._cached?.();
});

// ==================
// INIT
// ==================
async function init() {
  initStars();
  renderFavList();
  applyLightMode(state.lightMode);

  // Mark visited
  localStorage.setItem("nimbusVisited","1");

  // Auto-geolocate on first visit, else load default city
  if (state.firstVisit) {
    setStatus("Detecting your location…");
    const ok=await tryGeolocate();
    if (!ok) loadByCity(state.active.cityName);
  } else {
    loadByCity(state.active.cityName);
  }
}

init();