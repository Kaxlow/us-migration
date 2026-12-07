import {countyFlows} from './flow-data.js?v=atlas-5';
import {outcomeById} from './outcomes.js';
import {attachCountySearch,countySearchEntries} from './county-search.js?v=atlas-3';

const d3=globalThis.d3;
const canvas=document.getElementById('flow-canvas'),ctx=canvas.getContext('2d');
const countyInput=document.getElementById('flow-county'),yearInput=document.getElementById('flow-year'),modeInput=document.getElementById('flow-mode');
const status=document.getElementById('flow-status'),tip=document.getElementById('flow-tooltip');
const number=new Intl.NumberFormat('en-US');
const names=new Map(),places=new Map(),cache=new Map();
let meta,selected='08031',national=false,visibleFlows=[],countyShapes=[],stateShapes=[],hitShapes=[],hitFlows=[];
let yaw=0,pitch=.72,zoom=1,panX=0,panY=0,frame=0,version=0,playing=null,loading=false,width=0,height=0;
const background=document.createElement('canvas'),base=background.getContext('2d');
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
const motionButton=document.getElementById('flow-motion');
let animateFlows=!reducedMotion.matches,motionChosen=false;
let sceneDirty=true,projectedFlows=[];
let totals, pointer, countyRates=new Map();
const unavailable='#d4d3ce',rateColor=d3.scaleLinear().clamp(true);
const rateFormat=new Intl.NumberFormat('en-US',{maximumFractionDigits:1});
const smallRateFormat=new Intl.NumberFormat('en-US',{maximumSignificantDigits:2});
const formatRate=value=>Math.abs(value)<1?smallRateFormat.format(value):rateFormat.format(value);
function movementLabel(mode){
  if(national)return outcomeById(mode).label;
  const label={inflow:'Inflow to',outflow:'Outflow from',net:'Net flow into'};
  return label[mode]+' '+formatCounty(selected);
}
function totalMovement(mode,inflow,outflow){
  if(mode==='inflow')return inflow;
  if(mode==='outflow')return outflow;
  if(Number.isFinite(inflow)&&Number.isFinite(outflow))return inflow-outflow;
  return null;
}
function updateCountyRates(year,mode,quantities){
  const net=mode==='net';
  countyRates=new Map();
  for(const [id,population,inflow,outflow] of totals.years[year]){
    const count=national?totalMovement(mode,inflow,outflow):quantities.get(id);
    if(Number.isFinite(count)&&population>0)countyRates.set(id,1000*count/population);
  }
  const limit=national?totals.colorLimits[mode]:d3.quantile(Array.from(countyRates.values(),Math.abs),.95)||1;
  const colors=net?['#236e66','#fff5df','#a54622']:['#fff5df',mode==='inflow'?'#a54622':'#236e66'];
  rateColor.domain(net?[-limit,0,limit]:[0,limit]).range(colors);
  document.querySelector('#rate-title').textContent=movementLabel(mode)+' per 1,000 residents of each mapped county';
  document.querySelector('#rate-ramp').style.background='linear-gradient(to right,'+colors.join(',')+')';
  document.querySelector('#rate-low').textContent=net?'≤ −'+formatRate(limit):'0';
  document.querySelector('#rate-mid').textContent=net?'0':formatRate(limit/2);
  document.querySelector('#rate-high').textContent='≥ '+formatRate(limit);
}
const formatCounty=id=>names.get(id)||id;
const fetchJSON=async url=>{const r=await fetch(url);if(!r.ok)throw Error(`Could not load ${url} (${r.status})`);return r.json();};

// An actual three-dimensional scene: counties lie on z=0, migration arcs rise
// above that plane, and a fixed perspective camera projects every vertex.
function project([x,y,z=0]){
  x-=500;y-=310;
  const a=x*Math.cos(yaw)-y*Math.sin(yaw),b=x*Math.sin(yaw)+y*Math.cos(yaw);
  const screenY=b*Math.cos(pitch)-z*Math.sin(pitch),depth=b*Math.sin(pitch)+z*Math.cos(pitch);
  const perspective=1600/(1600-depth),scale=Math.min(width/1080,height/600)*zoom;
  return [width/2+panX+a*scale*perspective,height*.5+panY+screenY*scale*perspective];
}
function projectedShape({id,rings}){
  const path=new Path2D();
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
  for(const ring of rings){
    ring.forEach((v,i)=>{
      const [x,y]=project(v);
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
      i?path.lineTo(x,y):path.moveTo(x,y);
    });
    path.closePath();
  }
  return {id,path,left,right,top,bottom};
}
function arc(flow){
  const a=places.get(flow.origin),b=places.get(flow.destination),lift=Math.min(190,30+Math.hypot(b[0]-a[0],b[1]-a[1])*.32);
  return Array.from({length:33},(_,i)=>{const t=i/32;return project([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,4*lift*t*(1-t)]);});
}
function arrowhead(context,x,y,angle,size){
  context.beginPath();context.moveTo(x,y);
  context.lineTo(x-Math.cos(angle-.45)*size,y-Math.sin(angle-.45)*size);
  context.lineTo(x-Math.cos(angle+.45)*size,y-Math.sin(angle+.45)*size);
  context.closePath();context.strokeStyle='#fffdf7';context.lineWidth=1.2;context.stroke();
  context.fillStyle='#202a53';context.fill();
}
function draw(time=0){
  frame=0;
  const rect=canvas.getBoundingClientRect(),dpr=Math.min(devicePixelRatio||1,2);
  width=rect.width;height=rect.height;
  if(canvas.width!==Math.round(width*dpr)||canvas.height!==Math.round(height*dpr)){canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);sceneDirty=true;}
  if(sceneDirty){
    background.width=canvas.width;background.height=canvas.height;
    base.setTransform(dpr,0,0,dpr,0,0);hitShapes=countyShapes.map(projectedShape);
    for(const {id,path} of hitShapes){
      const rate=countyRates.get(id);
      base.fillStyle=!national&&id===selected?'#293d36':Number.isFinite(rate)?rateColor(rate):unavailable;base.fill(path);
      base.strokeStyle='#fffdf799';base.lineWidth=.35;base.stroke(path);
    }
    base.strokeStyle='#8d9f8b';base.lineWidth=.7;
    for(const shape of stateShapes)base.stroke(projectedShape(shape).path);
    const max=Math.max(1,...visibleFlows.map(f=>f.quantity));
    projectedFlows=[...visibleFlows].reverse().map(flow=>({flow,points:arc(flow),lineWidth:.6+6*flow.quantity/max}));
    // Cache the fixed arcs with the map. Only the traveling heads need repainting.
    for(const {points,lineWidth} of projectedFlows){
      base.beginPath();points.forEach(([x,y],i)=>i?base.lineTo(x,y):base.moveTo(x,y));
      base.strokeStyle='#202a53';base.globalAlpha=.65;base.lineWidth=lineWidth;base.stroke();
      const [x,y]=points[29],previous=points[27];
      arrowhead(base,x,y,Math.atan2(y-previous[1],x-previous[0]),3+lineWidth*1.7);
    }
    hitFlows=projectedFlows;sceneDirty=false;
    if(pointer)showTooltip(pointer);
  }
  ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(background,0,0);
  ctx.setTransform(dpr,0,0,dpr,0,0);
  if(animateFlows)for(const {flow,points,lineWidth} of projectedFlows){
    const phase=(Number(flow.id)%97)/97;
    const position=((time/2400+phase)%1)*32,index=Math.floor(position),t=position-index;
    const a=points[index],b=points[index+1],x=a[0]+(b[0]-a[0])*t,y=a[1]+(b[1]-a[1])*t;
    arrowhead(ctx,x,y,Math.atan2(b[1]-a[1],b[0]-a[0]),Math.min(9,3+lineWidth));
  }
  ctx.globalAlpha=1;
  const selectedPoint=!national&&places.has(selected)?project(places.get(selected)):null;
  if(selectedPoint&&selectedPoint[0]>=0&&selectedPoint[0]<=width&&selectedPoint[1]>=0&&selectedPoint[1]<=height){
    const [x,y]=selectedPoint;
    ctx.beginPath();ctx.arc(x,y,5,0,Math.PI*2);ctx.fillStyle='#293d36';ctx.fill();ctx.strokeStyle='#fffdf7';ctx.lineWidth=2;ctx.stroke();
    ctx.font='600 12px "Noto Sans", sans-serif';ctx.textAlign='center';
    const label=formatCounty(selected).split(',')[0],w=ctx.measureText(label).width+14;
    const lx=Math.max(w/2+2,Math.min(width-w/2-2,x)),ly=Math.max(24,y-13);
    ctx.fillStyle='#fffdf7ee';ctx.fillRect(lx-w/2,ly-15,w,21);ctx.fillStyle='#293d36';ctx.fillText(label,lx,ly);
  }
  canvas.dataset.rendered='true';canvas.dataset.flowCount=String(visibleFlows.length);
  if(visibleFlows.length&&animateFlows&&!document.hidden)frame=requestAnimationFrame(draw);
}
function requestDraw(){sceneDirty=true;if(!frame&&!document.hidden)frame=requestAnimationFrame(draw);}
function geometry(feature,projection){
  const rings=[];let ring;
  d3.geoStream(feature,projection.stream({polygonStart(){},polygonEnd(){},lineStart(){ring=[];rings.push(ring);},lineEnd(){},point(x,y){ring?.push([x,y,0]);},sphere(){}}));
  return {id:feature.id,rings:rings.filter(r=>r.length>2)};
}
function stop(){clearTimeout(playing);playing=null;document.getElementById('flow-play').textContent='Play years';document.getElementById('flow-play').setAttribute('aria-pressed','false');}
async function update(){
  const ticket=++version,year=yearInput.value,county=selected,mode=modeInput.value;
  visibleFlows=[];countyRates.clear();tip.hidden=true;requestDraw();
  const key=document.querySelector('.rate-key');
  key.hidden=!national;
  const period=yearInput.selectedOptions[0].textContent;
  if(national){
    loading=false;status.textContent='';
    updateCountyRates(year,mode);
    canvas.setAttribute('aria-label',`3D ${mode} map for all US counties, ${period}. Hover a county for its migration rate per 1,000 residents. Drag or use arrow keys to pan; plus and minus zoom.`);
    return;
  }
  loading=true;status.textContent=`Loading ${period} flows for ${formatCounty(county)}…`;
  canvas.setAttribute('aria-label',status.textContent);
  try{
    if(!cache.has(year))cache.set(year,fetchJSON(`data/flows/${year}.json`).catch(e=>{cache.delete(year);throw e;}));
    const data=await cache.get(year);if(ticket!==version)return;
    const selection=countyFlows(data.flows,county,mode);
    updateCountyRates(year,mode,selection.quantities);
    key.hidden=false;
    visibleFlows=selection.flows.filter(f=>places.has(f.origin)&&places.has(f.destination));
    status.textContent=selection.flows.length?'':mode==='net'?'No nonzero bilateral net flows can be calculated for this selection.':'No published flows are available for this selection.';
    const cityHint = {'48015':'For the city of Austin, select Travis County, which contains most of the city.', '16015':'For the city of Boise, select Ada County.'}[county];
    if (cityHint) status.textContent += (status.textContent ? ' ' : '') + cityHint;
    canvas.setAttribute('aria-label',`3D ${mode} map for ${formatCounty(county)}, ${data.period_start}–${year}. Counties shaded by rate per 1,000 residents. ${visibleFlows.length} arrows. Drag or use arrow keys to pan; plus and minus zoom. Hover a county or flow for its value.`);
    requestDraw();
  }catch(error){if(ticket!==version)return;stop();status.replaceChildren(document.createTextNode(error.message+' '));const retry=document.createElement('button');retry.textContent='Retry loading flows';retry.onclick=update;status.append(retry);}
  finally{if(ticket===version)loading=false;}
}
function setCounty(id){selected=id;countyInput.value=`${formatCounty(id)} · ${id}`;countyInput.setCustomValidity('');stop();update();}
const countyView=document.getElementById('view-county'),nationalView=document.getElementById('view-national');
const playButton=document.getElementById('flow-play');
function changeView(allCounties){
  if(national===allCounties)return;
  stop();national=allCounties;
  countyView.setAttribute('aria-pressed',String(!national));
  nationalView.setAttribute('aria-pressed',String(national));
  for(const element of [countyInput.parentElement,motionButton,document.getElementById('arrow-key')])element.hidden=national;
  update();
}
countyView.onclick=()=>changeView(false);
nationalView.onclick=()=>changeView(true);
for(const control of [yearInput,modeInput])control.addEventListener('change',()=>{stop();update();});
playButton.onclick=()=>{
  if(playing){stop();return;}
  playButton.textContent='Pause years';playButton.setAttribute('aria-pressed','true');
  const tick=async()=>{
    const currentTimer=playing;
    if(!currentTimer)return;
    if(!loading){const index=meta.years.indexOf(+yearInput.value);yearInput.value=meta.years[(index+1)%meta.years.length];await update();}
    if(playing===currentTimer)playing=setTimeout(tick,1600);
  };
  playing=setTimeout(tick,100);
};
function reset(){yaw=0;pitch=.72;zoom=1;panX=0;panY=0;requestDraw();}
const zoomBy=factor=>{zoom=Math.max(.55,Math.min(5,zoom*factor));requestDraw();};
document.getElementById('flow-reset').onclick=reset;
document.getElementById('flow-zoom-in').onclick=()=>zoomBy(1.2);
document.getElementById('flow-zoom-out').onclick=()=>zoomBy(1/1.2);
canvas.addEventListener('wheel',e=>{e.preventDefault();zoomBy(Math.exp(-e.deltaY*.001));},{passive:false});
canvas.addEventListener('keydown',e=>{
  if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','=','-','0'].includes(e.key))return;
  e.preventDefault();
  if(e.key==='ArrowLeft')panX-=30;if(e.key==='ArrowRight')panX+=30;
  if(e.key==='ArrowUp')panY-=30;if(e.key==='ArrowDown')panY+=30;
  if(e.key==='+'||e.key==='=')zoomBy(1.15);if(e.key==='-')zoomBy(1/1.15);if(e.key==='0')reset();requestDraw();
});
let drag;
function countyAt(x,y){
  ctx.save();ctx.resetTransform();
  const shape=hitShapes.findLast(s=>x>=s.left&&x<=s.right&&y>=s.top&&y<=s.bottom&&ctx.isPointInPath(s.path,x,y));
  ctx.restore();return shape;
}
canvas.addEventListener('pointerdown',e=>{if(e.button!==0)return;pointer=null;drag={id:e.pointerId,x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY};canvas.setPointerCapture(e.pointerId);tip.hidden=true;});
canvas.addEventListener('pointermove',e=>{
  if(drag){panX+=e.clientX-drag.x;panY+=e.clientY-drag.y;drag.x=e.clientX;drag.y=e.clientY;requestDraw();return;}
  pointer={clientX:e.clientX,clientY:e.clientY};
  if(!sceneDirty)showTooltip(pointer);
});
function showTooltip(position){
  const rect=canvas.getBoundingClientRect(),x=position.clientX-rect.left,y=position.clientY-rect.top;
  if(loading||drag||x<0||y<0||x>width||y>height){tip.hidden=true;return;}
  const county=countyAt(x,y),lines=[];
  if(county){
    const rate=countyRates.get(county.id),label=movementLabel(modeInput.value);
    lines.push(formatCounty(county.id),yearInput.selectedOptions[0]?.textContent);
    if(!national&&county.id===selected)lines.push('Selected county');
    else lines.push(Number.isFinite(rate)?`${label}: ${formatRate(rate)} per 1,000 residents`:`${label}: rate unavailable`);
  }
  let nearest=null,best=Infinity;
  for(const candidate of hitFlows)for(let i=1;i<candidate.points.length;i++){
    const [a,b]=[candidate.points[i-1],candidate.points[i]],dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy||1)));
    const distance=(x-a[0]-t*dx)**2+(y-a[1]-t*dy)**2;
    if(distance<best&&distance<=(candidate.lineWidth/2+1.5)**2){best=distance;nearest=candidate.flow;}
  }
  if(nearest)lines.push(`Flow: ${formatCounty(nearest.origin)} → ${formatCounty(nearest.destination)} · ${number.format(nearest.quantity)} ${modeInput.value==='net'?'net ':''}IRS individuals`);
  tip.textContent=lines.join('\n');tip.hidden=!lines.length;
  tip.style.left=Math.max(0,Math.min(width-tip.offsetWidth,x+12))+'px';
  tip.style.top=Math.max(0,Math.min(height-tip.offsetHeight,y+12))+'px';
}
canvas.addEventListener('pointerup',e=>{
  if(!national&&drag&&Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY)<5){
    const rect=canvas.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top;
    const shape=countyAt(x,y);
    if(shape&&names.has(shape.id))setCounty(shape.id);
  }
  drag=null;
});
canvas.addEventListener('pointercancel',()=>{drag=null;pointer=null;tip.hidden=true;});
canvas.addEventListener('pointerleave',()=>{pointer=null;tip.hidden=true;});
new ResizeObserver(requestDraw).observe(canvas);
function pauseAnimation(){cancelAnimationFrame(frame);frame=0;}
function updateMotion(){
  motionButton.textContent=animateFlows?'Pause flows':'Animate flows';
  motionButton.setAttribute('aria-pressed',String(animateFlows));
  pauseAnimation();requestDraw();
}
motionButton.onclick=()=>{motionChosen=true;animateFlows=!animateFlows;updateMotion();};
reducedMotion.addEventListener('change',()=>{if(!motionChosen){animateFlows=!reducedMotion.matches;updateMotion();}});
updateMotion();
document.addEventListener('visibilitychange',()=>{if(document.hidden){stop();pauseAnimation();}else requestDraw();});
window.addEventListener('pagehide',()=>{stop();pauseAnimation();});
window.addEventListener('pageshow',requestDraw);

async function locateVisitor(){
  try{
    const response=await fetch('https://ipapi.co/json/',{
      signal:AbortSignal.timeout(3500),credentials:'omit',referrerPolicy:'no-referrer'
    });
    if(!response.ok)return null;
    const {country_code,longitude,latitude}=await response.json();
    if(country_code==='US'&&Number.isFinite(longitude)&&Number.isFinite(latitude))return [longitude,latitude];
  }catch{/* A blocked or timed-out IP lookup uses the Denver default. */}
  return null;
}
async function init(){
  try{
    const [metadata,geo,states,annual,location]=await Promise.all([fetchJSON('data/flows/metadata.json'),fetchJSON('data/county.geojson'),fetchJSON('data/state.geojson'),fetchJSON('data/flows/county-totals.json'),locateVisitor()]);
    meta=metadata;totals=annual;
    if(location)selected=geo.features.find(f=>d3.geoContains(f,location))?.id||selected;
    const counties=[...new Map([...countySearchEntries(geo,states),...meta.counties].map(c=>[c.id,c])).values()];
    counties.forEach(c=>names.set(c.id,c.name));
    const projection=d3.geoAlbersUsa().translate([500,310]).scale(1250);
    countyShapes=geo.features.map(f=>geometry(f,projection));stateShapes=states.features.map(f=>geometry(f,projection));
    for(const f of geo.features){const point=projection(d3.geoCentroid(f));if(point)places.set(f.id,[...point,0]);}
    attachCountySearch(countyInput,document.getElementById('flow-counties'),counties,setCounty);
    yearInput.innerHTML=meta.years.map(y=>`<option value="${y}">${y-1}–${y}</option>`).join('');yearInput.value=meta.years.at(-1);
    for(const el of [countyInput,yearInput,modeInput,playButton,motionButton,countyView,nationalView])el.disabled=false;
    setCounty(selected);
  }catch(error){status.replaceChildren(document.createTextNode(error.message+' '));const retry=document.createElement('button');retry.textContent='Retry atlas';retry.onclick=init;status.append(retry);}
}
init();
