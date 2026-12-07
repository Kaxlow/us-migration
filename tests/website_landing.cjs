// Verify real flow arithmetic, perspective interaction, all controls and layouts.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../website');
let seedLegacy=false;
const server=require('node:http').createServer((req,res)=>{
  if(req.url==='/cache-fixture.html'){
    res.setHeader('Content-Type','text/html');
    res.end('<link rel="stylesheet" href="landing.css"><script src="landing.js"></script><script type="module" src="county-search.js"></script>');return;
  }
  if(seedLegacy&&['/landing.css','/landing.js','/county-search.js'].includes(req.url)){
    res.setHeader('Cache-Control','public, max-age=3600');
    res.setHeader('Content-Type',req.url.endsWith('.css')?'text/css':'text/javascript');
    res.end(req.url.endsWith('.css')?'.atlas-title{text-align:left!important}':'window.cachedLegacyAtlas=true;');return;
  }
  const file=path.join(root,decodeURIComponent(req.url.split('?')[0]==='/'?'index.html':req.url.split('?')[0]));
  try{res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.geojson':'application/json','.svg':'image/svg+xml'})[path.extname(file)]||'text/plain');res.end(fs.readFileSync(file));}catch{res.statusCode=404;res.end();}
});
(async()=>{
  const {countyFlows}=await import('../website/flow-data.js');
  const fixture=[['A','B',30],['B','A',50],['A','C',12],['D','A',null],['A','E',7],['E','A',7],['A','A',99]];
  assert.equal(countyFlows(fixture,'A','inflow').flows[0].quantity,50);
  assert.equal(countyFlows(fixture,'A','outflow').flows.length,3);
  const net=countyFlows(fixture,'A','net');
  assert.deepEqual(net.flows.map(f=>[f.origin,f.destination,f.quantity]),[['B','A',20]]);
  assert.equal(net.unknown,2);assert.equal(net.balanced,1);
  assert.equal(net.quantities.get('E'),0);
  assert.equal(net.quantities.has('C'),false);
  assert.deepEqual(countyFlows(fixture,'B','net').flows.map(f=>[f.origin,f.destination,f.quantity]),[['B','A',20]]);
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const url=`http://127.0.0.1:${server.address().port}/`;
  let browser;
  try{
    browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{})});
    // Revisit after an update with obsolete unversioned CSS and modules cached.
    // This separate context uses real HTTP caching (request routing disables it).
    const cachedPage=await browser.newPage();
    await cachedPage.addInitScript(()=>{
      const fetchLocal=window.fetch;
      window.fetch=(url,...args)=>url==='https://ipapi.co/json/'?Promise.reject(new TypeError('Offline')):fetchLocal(url,...args);
    });
    seedLegacy=true;await cachedPage.goto(url+'cache-fixture.html');seedLegacy=false;
    assert.equal(await cachedPage.evaluate(()=>window.cachedLegacyAtlas),true);
    await cachedPage.goto(url+'landing.html');
    await cachedPage.waitForFunction(()=>+document.querySelector('#flow-canvas').dataset.flowCount>0);
    assert.match(await cachedPage.locator('#flow-county').inputValue(),/Denver/);
    assert.equal(await cachedPage.evaluate(()=>window.cachedLegacyAtlas),undefined);
    assert.equal(await cachedPage.locator('h1').evaluate(el=>getComputedStyle(el).textAlign),'center');
    await cachedPage.close();
    const page=await browser.newPage({deviceScaleFactor:2}),errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.route('https://ipapi.co/json/',r=>r.fulfill({json:{country_code:'US',latitude:34.0522,longitude:-118.2437}}));
    await page.goto(url+'landing.html');
    await page.waitForFunction(()=>document.querySelector('#flow-county').value.includes('Los Angeles'));
    await page.route('https://ipapi.co/json/',r=>r.fulfill({json:{country_code:'CA',latitude:43.65,longitude:-79.38}}));
    await page.route('https://kennethlow.com/**',r=>r.fulfill({body:''}));
    await page.addInitScript(()=>{const move=Path2D.prototype.moveTo;Path2D.prototype.moveTo=function(x,y){if(window.mapVertices?.length<12)window.mapVertices.push([x,y]);return move.call(this,x,y);};window.mapVertices=[];});
    await page.goto(url);await page.waitForURL('**/landing.html');
    await page.waitForFunction(()=>+document.querySelector('#flow-canvas').dataset.flowCount>0);
    assert.equal(await page.locator('#flow-year option').count(),15);
    const data=JSON.parse(fs.readFileSync(path.join(root,'data/flows/2023.json')));
    const rates=JSON.parse(fs.readFileSync(path.join(root,'data/flows/county-totals.json')));
    const names=new Map(JSON.parse(fs.readFileSync(path.join(root,'data/flows/metadata.json'))).counties.map(c=>[c.id,c.name]));
    const geo=JSON.parse(fs.readFileSync(path.join(root,'data/county.geojson')));
    // Project known county interiors independently and inspect the tooltip at the
    // displayed CSS-pixel location, including with a 2x backing canvas.
    async function countyPoint(id,zoom,dx=0,dy=0){
      return page.evaluate(({feature,zoom,dx,dy})=>{
        const rect=document.querySelector('#flow-canvas').getBoundingClientRect();
        const [x,y]=d3.geoAlbersUsa().translate([500,310]).scale(1250)(d3.geoCentroid(feature));
        const scale=Math.min(rect.width/1080,rect.height/600)*zoom*1600/(1600-(y-310)*Math.sin(.72));
        return [rect.x+rect.width/2+dx+(x-500)*scale,rect.y+rect.height/2+dy+(y-310)*Math.cos(.72)*scale];
      },{feature:geo.features.find(f=>f.id===id),zoom,dx,dy});
    }
    async function checkCounty(id,state,mode,zoom,dx=0,dy=0,year=2023){
      const [x,y]=await countyPoint(id,zoom,dx,dy);
      await page.mouse.move(x,y);
      const [,population,inflow,outflow]=rates.years[year].find(r=>r[0]===id);
      const rate=1000*({inflow,outflow,net:inflow-outflow}[mode])/population;
      const formatted=new Intl.NumberFormat('en-US',Math.abs(rate)<1?{maximumSignificantDigits:2}:{maximumFractionDigits:1}).format(rate);
      await page.waitForFunction(({name,value})=>{
        const tip=document.querySelector('#flow-tooltip');
        return !tip.hidden&&tip.textContent.split('\n')[0]===name&&tip.textContent.includes(value+' per 1,000 residents');
      },{name:names.get(id),value:formatted});
      assert(names.get(id).includes(state));
      const fillMatches=await page.evaluate(({x,y,rate,limit,mode})=>{
        const canvas=document.querySelector('#flow-canvas'),rect=canvas.getBoundingClientRect();
        const ramp=document.querySelector('#rate-ramp').style.background;
        const colors=ramp.match(/rgb\([^)]+\)|#[a-f0-9]{6}/gi);
        const scale=d3.scaleLinear().domain(mode==='net'?[-limit,0,limit]:[0,limit]).range(colors).clamp(true);
        const {r,g,b}=d3.rgb(scale(rate));
        const px=Math.round((x-rect.left)*canvas.width/rect.width);
        const py=Math.round((y-rect.top)*canvas.height/rect.height);
        const patch=canvas.getContext('2d').getImageData(px-4,py-4,9,9).data;
        for(let i=0;i<patch.length;i+=4)if(patch[i]===r&&patch[i+1]===g&&patch[i+2]===b)return true;
        return false;
      },{x,y,rate,limit:rates.colorLimits[mode],mode});
      assert(fillMatches,`${names.get(id)} fill matches the ${mode} legend for ${year}`);
    }
    assert.equal(await page.getByRole('combobox',{name:'Period',exact:true}).count(),1);
    assert.match(await page.locator('#flow-county').inputValue(),/Denver/);
    assert.equal(await page.locator('.atlas-source a').count(),3);
    for(const [fips,hint,count] of [['48015','Travis County',6], ['16015','Ada County',2]]){
      await page.locator('#flow-county').fill(fips);
      await page.locator('#flow-county').press('Enter');
      await page.waitForFunction(({hint,count})=>document.querySelector('#flow-status').textContent.includes(hint)
        && Number(document.querySelector('#flow-canvas').dataset.flowCount)===count,{hint,count});
    }
    await page.locator('#flow-county').fill('08031');await page.locator('#flow-county').press('Enter');
    const larimer=rates.years['2023'].find(row=>row[0]==='08069');
    for(const mode of ['inflow','outflow','net']){
      await page.locator('#flow-mode').selectOption(mode);
      await page.waitForFunction(m=>document.querySelector('#flow-canvas').getAttribute('aria-label').startsWith('3D '+m+' map'),mode);
      const expected=countyFlows(data.flows,'08031',mode);
      await page.waitForFunction(count=>+document.querySelector('#flow-canvas').dataset.flowCount===count,expected.flows.length);
      // Larimer sent 856 people to Denver and received 755 from Denver.
      const rate=1000*({inflow:856,outflow:755,net:101}[mode])/larimer[1];
      const value=new Intl.NumberFormat('en-US',rate<1?{maximumSignificantDigits:2}:{maximumFractionDigits:1}).format(rate);
      await page.mouse.move(...await countyPoint('08069',1));
      await page.waitForFunction(value=>{
        const tip=document.querySelector('#flow-tooltip');
        return !tip.hidden&&tip.textContent.startsWith('Larimer County, Colorado')&&tip.textContent.includes('Denver County, Colorado: '+value+' per 1,000 residents');
      },value);
      assert.equal(await page.locator('#rate-mid').innerText()==='0',mode==='net');
      const before=await page.locator('#flow-canvas').evaluate(c=>c.toDataURL());
      await page.waitForFunction(before=>document.querySelector('#flow-canvas').toDataURL()!==before,before);
    }
    await page.mouse.move(...await countyPoint('35007',1));
    await page.waitForFunction(()=>document.querySelector('#flow-tooltip').textContent.includes('rate unavailable'));
    await page.locator('#view-national').click();
    await page.waitForFunction(()=>document.querySelector('#flow-canvas').dataset.flowCount==='0');
    assert.deepEqual(await page.locator('#flow-controls :is(input,select,button):visible').evaluateAll(els=>els.map(el=>el.id)),['flow-year','flow-mode','flow-play']);
    await page.getByRole('button',{name:'Play years'}).click();
    await page.waitForFunction(()=>document.querySelector('#flow-canvas').getAttribute('aria-label').includes('all US counties, 2008–2009'));
    await page.getByRole('button',{name:'Pause years'}).click();
    await page.waitForTimeout(1750);
    assert.equal(await page.locator('#flow-year').inputValue(),'2009');
    await page.locator('#flow-year').selectOption('2023');
    assert.equal(await page.locator('#arrow-key').isVisible(),false);
    for(const mode of ['inflow','outflow','net']){
      await page.locator('#flow-mode').selectOption(mode);
      await checkCounty('08071','Colorado',mode,1);
    }
    const nationalImage=await page.locator('#flow-canvas').evaluate(c=>c.toDataURL());
    await page.waitForTimeout(160);
    assert.equal(await page.locator('#flow-canvas').evaluate(c=>c.toDataURL()),nationalImage);
    await page.locator('#flow-zoom-in').click();await page.locator('#flow-zoom-in').click();
    await page.locator('#flow-canvas').focus();await page.keyboard.press('ArrowRight');
    await checkCounty('08071','Colorado','net',1.44,30);
    await checkCounty('35007','New Mexico','net',1.44,30);
    await page.locator('#flow-year').selectOption('2009');
    await checkCounty('08071','Colorado','net',1.44,30,0,2009);
    await page.getByRole('button',{name:'Select a county'}).click();
    assert.match(await page.locator('#flow-county').inputValue(),/Denver/);
    await page.mouse.move(...await countyPoint('08071',1.44,30));
    const lasAnimas=rates.years['2009'].find(row=>row[0]==='08071');
    const signedNet=new Intl.NumberFormat('en-US',{maximumFractionDigits:1}).format(1000*(13-30)/lasAnimas[1]);
    await page.waitForFunction(rate=>{
      const text=document.querySelector('#flow-tooltip').textContent;
      return text.includes('2008–2009')&&text.includes('Net flow into Denver County, Colorado: '+rate+' per 1,000 residents');
    },signedNet);
    await page.locator('#flow-reset').click();
    await page.locator('#flow-county').fill('06037');await page.locator('#flow-county').press('Enter');
    await page.waitForFunction(()=>document.querySelector('#flow-canvas').getAttribute('aria-label').includes('Los Angeles'));
    await page.locator('#flow-year').selectOption('2009');
    await page.waitForFunction(()=>document.querySelector('#flow-canvas').getAttribute('aria-label').includes('2008–2009'));
    await page.locator('#flow-mode').selectOption('inflow');
    await page.waitForFunction(()=>document.querySelector('#flow-canvas').getAttribute('aria-label').startsWith('3D inflow'));
    const image=await page.locator('#flow-canvas').evaluate(c=>c.toDataURL());
    await page.locator('#flow-canvas').focus();await page.keyboard.press('ArrowRight');
    await page.waitForFunction(before=>document.querySelector('#flow-canvas').toDataURL()!==before,image);
    await page.locator('#flow-reset').click();
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.locator('#flow-county').fill('Texas');
    assert.equal(await page.locator('#flow-counties button').count(),254);
    await page.locator('#flow-county').press('ArrowDown');await page.keyboard.press('Enter');
    assert.match(await page.locator('#flow-county').inputValue(),/Anderson County, Texas/);
    await page.locator('#flow-county').fill('08031');await page.locator('#flow-county').press('Enter');
    await page.waitForFunction(()=>document.querySelector('#flow-canvas').getAttribute('aria-label').includes('Denver'));
    await page.evaluate(()=>window.mapVertices=[]);await page.locator('#flow-reset').click();
    await page.waitForFunction(()=>window.mapVertices.length===12);
    const vertices=await page.evaluate(()=>window.mapVertices);
    const bounds=await page.locator('#flow-canvas').boundingBox();
    await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
    await page.mouse.down();await page.evaluate(()=>window.mapVertices=[]);
    await page.mouse.move(bounds.x+bounds.width/2+60,bounds.y+bounds.height/2+30);await page.mouse.up();
    await page.waitForFunction(()=>window.mapVertices.length===12);
    const moved=await page.evaluate(()=>window.mapVertices);
    vertices.forEach(([x,y],i)=>{assert(Math.abs(moved[i][0]-x-60)<.01);assert(Math.abs(moved[i][1]-y-30)<.01);});
    const still=await page.locator('#flow-canvas').evaluate(c=>c.toDataURL());
    await page.waitForTimeout(150);assert.equal(await page.locator('#flow-canvas').evaluate(c=>c.toDataURL()),still);
    assert.equal(await page.locator('#flow-motion').innerText(),'Animate flows');
    await page.locator('#flow-motion').click();
    assert.equal(await page.locator('#flow-motion').getAttribute('aria-pressed'),'true');
    const resumed=await page.locator('#flow-canvas').evaluate(c=>c.toDataURL());
    await page.waitForFunction(before=>document.querySelector('#flow-canvas').toDataURL()!==before,resumed);
    await page.locator('#flow-motion').click();
    await page.waitForTimeout(100);
    const paused=await page.locator('#flow-canvas').evaluate(c=>c.toDataURL());
    await page.waitForTimeout(150);assert.equal(await page.locator('#flow-canvas').evaluate(c=>c.toDataURL()),paused);
    await page.locator('#flow-motion').click();
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.locator('#flow-play').click();
    await page.waitForFunction(()=>document.querySelector('#flow-year').value!=='2009');
    await page.locator('#flow-play').click();assert.equal(await page.locator('#flow-play').getAttribute('aria-pressed'),'false');
    await page.locator('#flow-county').fill('08031');await page.locator('#flow-county').press('Enter');
    await page.locator('#flow-year').selectOption('2023');
    await page.waitForFunction(()=>document.querySelector('#flow-canvas').getAttribute('aria-label').includes('2022–2023'));
    for(const view of ['All counties','Select a county']){
      await page.getByRole('button',{name:view,exact:true}).click();
      for(const [width,height] of [[1366,768],[1024,600],[768,1024],[390,667],[320,568],[667,375],[568,320]]){
        await page.setViewportSize({width,height});
        const layout=await page.evaluate(()=>({
          width:document.documentElement.scrollWidth,
          height:document.documentElement.scrollHeight,
          map:document.querySelector('#flow-canvas').getBoundingClientRect().height,
          sourceBottom:document.querySelector('.atlas-source').getBoundingClientRect().bottom
        }));
        assert(layout.width<=width+1 && layout.height<=height+1 && layout.sourceBottom<=height+1 && layout.map>=64,
          `${view} at ${width}×${height}: ${JSON.stringify(layout)}`);
      }
    }
    for(const width of [1440,768,390]){
      await page.setViewportSize({width,height:900});
      await page.waitForTimeout(200);
      assert(!(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)),`${width}: landing overflows`);
      assert.equal(await page.locator('header,footer,.map-guide,.flow-records,#flow-scale').count(),0);
      assert.equal(await page.locator('h1').innerText(),'US County Migration Atlas');
      assert.equal(await page.locator('#flow-status').innerText(),'');
      const action=await page.locator('.analysis-button').boundingBox(),panel=await page.locator('.flow-explorer').boundingBox();
      const rightInset=panel.x+panel.width-action.x-action.width;
      assert(action.y-panel.y>=10&&action.y-panel.y<=24&&rightInset>=10&&rightInset<=26,'analysis link inset at panel top right');
      const views=await page.locator('.map-views').boundingBox();
      assert(views.y>=action.y+action.height||views.x+views.width<=action.x,'link clears the view selector');
      assert.equal(await page.locator('#flow-county').getAttribute('placeholder'),'Search by county or state');
      await page.screenshot({path:path.resolve(__dirname,`../data/interim/landing-${width}.png`),fullPage:true});
      await page.goto(url+'index.html#introduction/section-research-framework');await page.waitForSelector('#q10');
      await page.waitForTimeout(200);
      const box=await page.locator('.framework-visual').boundingBox();
      assert(box.y>=0&&box.y+box.height<=900,`${width}: entire framework fits viewport (${JSON.stringify(box)})`);
      await page.locator('#q10').click();assert.match(await page.locator('#framework-detail').innerText(),/magnitude/);
      await page.screenshot({path:path.resolve(__dirname,`../data/interim/framework-${width}.png`)});
      await page.goto(url+'landing.html');await page.waitForFunction(()=>+document.querySelector('#flow-canvas').dataset.flowCount>0);
    }
    await page.locator('.analysis-button').click();await page.waitForURL('**/index.html*');
    // Every fitted tree, including the largest: rectangles never intersect.
    await page.goto(url+'index.html#dectrees/section-results');await page.waitForSelector('#tree-target');
    for(const outcome of ['outflow','net'])for(const depth of ['2','4','6']){
      await page.locator('#tree-target').selectOption(outcome);await page.locator('#tree-depth').selectOption(depth);
      const overlaps=await page.locator('.tree-scroll g[role=button] rect').evaluateAll(nodes=>{
        const boxes=nodes.map(n=>n.getBoundingClientRect());let count=0;
        for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){const a=boxes[i],b=boxes[j];if(a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top)count++;}return count;
      });assert.equal(overlaps,0,`${outcome} depth ${depth}: overlapping nodes`);
    }
    assert.deepEqual(errors,[]);console.log('Flow calculations, missing pairs, selectors, playback, state search, panning, flow animation and reduced motion, responsive layouts, framework and tree spacing passed');
  }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
