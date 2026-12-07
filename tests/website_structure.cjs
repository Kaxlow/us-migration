// Verify incremental loading, stable references, chapter recovery and the research story.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../website');
const server=require('node:http').createServer((req,res)=>{
  const file=path.join(root,decodeURIComponent(req.url.split('?')[0]==='/'?'index.html':req.url.split('?')[0]));
  try{res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.geojson':'application/json','.svg':'image/svg+xml','.png':'image/png'})[path.extname(file)]||'text/plain');res.end(fs.readFileSync(file));}catch{res.statusCode=404;res.end();}
});
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url=`http://127.0.0.1:${server.address().port}/`;
  let browser;
  try{
    browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{})});
    const page=await browser.newPage(),errors=[],requests=[];
    page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));
    await page.route('https://kennethlow.com/**',r=>r.fulfill({body:''}));
    await page.goto(url+'#introduction');await page.waitForSelector('#q10');
    assert(!requests.some(r=>/data\/(exploration|clustering|pca|classification)\//.test(r)),'Overview requests only its own datasets and compact findings');
    assert.deepEqual(await page.locator('.nav-group-label').allTextContents(),['Overview','Data & Methods','Analyses','Findings']);
    assert.deepEqual(await page.locator('.nav-group').filter({hasText:'Analyses'}).locator('a').allTextContents().then(t=>t.slice(-2)),['Gradient Boosting','XGBoost']);
    assert.equal(await page.locator('[id^="answer-q"]').count(),10);
    assert.equal(await page.locator('#section-research-framework').evaluate(h=>h.parentElement.nextElementSibling.querySelector('h2').id),'section-qa');
    assert.equal(await page.locator('.question-status').count(),0);
    assert.deepEqual(await page.locator('.subsection-links a[href*="/answer-q"]').allTextContents(), Array.from({length:10},(_,i)=>'Q'+(i+1)));
    assert(await page.locator('.qa-card p').first().evaluate(p=>getComputedStyle(p).maxWidth==='none'));
    assert(!/\[object Object\]|undefined/.test(await page.locator('main').innerText()));
    for(const width of [1440,768,390]){
      await page.setViewportSize({width,height:950});
      for(const slug of ['regression','adaboost']){
        await page.goto(url+'#'+slug+'/section-results');
        await page.waitForSelector('#section-results');
        if(slug==='regression'){
          const model=JSON.parse(fs.readFileSync(path.join(root,'data/regression/regression.json')));
          const table=page.locator('table').filter({has:page.getByRole('columnheader',{name:'Naive Bayes correct',exact:true})});
          const rows=await table.locator('tbody tr').allTextContents();
          assert.equal(rows.length,3);
          for(const [i,outcome] of ['inflow','outflow','net'].entries()){
            const cells=await table.locator('tbody tr').nth(i).locator('td').allTextContents();
            const correct=m=>m.confusion.reduce((sum,row,j)=>sum+row[j],0);
            assert.equal(Number(cells[2]),correct(model.naive_bayes[outcome].model));
            assert.equal(Number(cells[3]),correct(model.tasks[outcome].model));
          }
        }else{
          const table=page.locator('table').filter({has:page.getByRole('columnheader',{name:'Tree correct',exact:true})});
          const counts=await table.locator('tbody tr').evaluateAll(rows=>rows.map(row=>[...row.cells].slice(2,5).map(c=>Number(c.textContent))));
          assert.deepEqual(counts,[[341,345,4],[330,337,7],[399,440,41]]);
          const comparison=page.locator('.subsection-links a[href="#adaboost/section-results-decision-trees"]');
          await comparison.click();
          await page.waitForFunction(()=>document.activeElement.id==='section-results-decision-trees');
          assert.equal(await comparison.getAttribute('aria-current'),'location');
          await page.reload();
          await page.waitForFunction(()=>document.activeElement.id==='section-results-decision-trees');
          assert(await comparison.isVisible());
          await page.locator('#section-data-prep-training-set').evaluate(h=>h.scrollIntoView({block:'start'}));
          const currentSample=page.locator('.subsection-links a[aria-current="location"][href$="/section-data-prep-training-set"]');
          await currentSample.waitFor();
          assert(!await comparison.isVisible());
        }
        await page.waitForSelector('.section-nav[aria-label="'+(slug==='regression'?'Regression':'AdaBoost')+' sections"]');
        assert.equal(await page.locator('.chapter-answer .study-question').count(),1);
        assert(!/undefined|\[object Object\]/.test(await page.locator('main').innerText()));
        assert.deepEqual(await page.locator('.section-title').allTextContents(),['Overview','Data Prep','Code','Results','Conclusion']);
        assert(!(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)),slug+' overflows at '+width);
        await page.locator('.section-nav a[href="#'+slug+'/section-code"]').focus();
        await page.keyboard.press('Enter');
        const download=page.locator('a[download][href$=".py"]');
        const [code]=await Promise.all([page.waitForEvent('download'),download.click()]);
        assert.equal(code.suggestedFilename(),slug+'.py');
        await page.locator('#navigation a[href="#findings"]').click();
        await page.waitForSelector('#section-future-work');
        const future=page.locator('#section-future-work').locator('..');
        assert.equal(await future.locator('.question-status').count(),0);
        assert(!(await future.locator('.question b').allTextContents()).includes('q2'));
        const results=page.locator('#section-classification').locator('..').locator('table').first();
        const comparison=JSON.parse(fs.readFileSync(path.join(root,'data/xgboost/xgboost.json'))).comparison;
        const displayed=await results.locator('tbody tr').evaluateAll(rows=>rows.map(row=>Array.from(row.cells,cell=>cell.textContent)));
        assert.deepEqual(displayed,Object.entries(comparison).map(([name,{net,inflow,outflow}])=>[name,String(net),String(inflow),String(outflow)]));
        assert.equal(await page.locator('#section-limitations').textContent(),'Limitations');
        assert(!(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)),'findings overflows at '+width);
        await page.goBack();
        await page.waitForSelector('#section-code');
        assert.equal(new URL(page.url()).hash,'#'+slug+'/section-code');
      }
      for(const slug of ['gradientboosting','xgboost']){
        await page.goto(url+'#'+slug+'/section-results-comparison');
        await page.waitForSelector('#section-results-comparison');
        assert.deepEqual(await page.locator('.section-title').allTextContents(),['Overview','Data Prep','Code','Results','Conclusions']);
        for(const id of ['section-code','section-results','section-conclusions']){
          const tasks=['Classification of migration intensity and direction','Regression for migration rates'];
          assert.deepEqual(await page.locator('#'+id).locator('..').locator('h3').allTextContents(),tasks);
          assert.deepEqual(await page.locator('.subsection-links[aria-labelledby="'+id+'"] a').allTextContents(),tasks);
        }
        assert.equal(await page.locator('#section-results-comparison + p + p + .analysis-table tbody tr').count(),slug==='xgboost'?6:2);
        const classification=page.getByRole('region',{name:'Classification of migration intensity and direction'});
        const regression=page.getByRole('region',{name:'Regression for migration rates'});
        assert.equal(await classification.locator('#section-results-comparison').count(),1);
        assert.equal(await classification.locator('details').count(),3);
        assert.equal(await regression.locator('#section-results-rates').count(),1);
        assert.equal(await regression.locator('.analysis-table').count(),2);
        assert.equal(await page.locator('#section-overview').locator('..').locator('img').count(),2);
        assert(!(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)),slug+' overflows at '+width);
      }
      for(const slug of ['introduction','conclusion']){
        await page.goto(url+'#'+slug);await page.waitForSelector('.section-title');
        await page.evaluate(()=>document.fonts.ready);
        assert(!(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1)),`${slug} ${width} overflow`);
        await page.screenshot({path:path.resolve(__dirname,`../data/interim/story-${slug}-${width}.png`)});
      }
    }
    // A failed chapter remains retryable and does not affect the overview.
    let fail=true;
    await page.route('**/data/pca/pca.json',r=>fail?r.fulfill({status:503,body:'temporarily unavailable'}):r.continue());
    await page.goto(url+'#pca');await page.waitForSelector('#retry-chapter');
    await page.locator('a[href="#introduction"]').last().click();await page.waitForSelector('#q10');
    await page.locator('#navigation a[href="#pca"]').click();await page.waitForSelector('#retry-chapter');
    fail=false;await page.locator('#retry-chapter').click();await page.waitForSelector('#pca-quintiles circle');
    const pcaRequests=requests.filter(r=>r.endsWith('/data/pca/pca.json')).length;
    await page.locator('#navigation a[href="#introduction"]').click();await page.waitForSelector('#q10');
    await page.locator('#navigation a[href="#pca"]').click();await page.waitForSelector('#pca-quintiles circle');
    assert.equal(requests.filter(r=>r.endsWith('/data/pca/pca.json')).length,pcaRequests,'Successful data is cached');
    // Existing routes/aliases, explicit IDs, assets and repository notebook targets.
    for(const slug of ['introduction','conclusion','findings','data-prep-eda','clustering','pca','naivebayes','dectrees','regression','adaboost','gradientboosting','xgboost']){
      await page.goto(url+'#'+slug);await page.waitForSelector('.section-title');
      await page.waitForFunction(()=>!document.querySelector('main').hasAttribute('aria-busy'));
      const ids=await page.locator('.section-title').evaluateAll(els=>els.map(e=>e.id));
      if(ids.includes('section-overview')){
        const overview=await page.locator('#section-overview').locator('..').innerText();
        assert(!/\b(?:Q|Questions?\s+)\d+\b/i.test(overview),slug+' overview includes a question number');
      }
      assert.equal(new Set(ids).size,ids.length);assert(ids.every(Boolean));
      const sublinks=page.locator('.subsection-links a');
      assert(await sublinks.count()>0,slug+' has subsection links');
      assert(await sublinks.evaluateAll(links=>links.every(a=>document.getElementById(a.hash.split('/')[1]))));
      const local=await page.locator('a[href^="data/"],a[href^="assets/"],img').evaluateAll(els=>[...new Set(els.map(e=>e.getAttribute('href')||e.getAttribute('src')))]);
      for(const target of local)assert(fs.existsSync(path.join(root,target)),`${slug}: ${target}`);
      const notebooks=await page.locator('a[href*="/notebooks/"]').evaluateAll(els=>els.map(e=>e.href));
      for(const href of notebooks){
        const [file,anchor]=decodeURIComponent(href.split('/notebooks/')[1]).split('#');
        const notebook=path.join(root,'../notebooks',file);assert(fs.existsSync(notebook),href);
        if(anchor){const cells=JSON.parse(fs.readFileSync(notebook)).cells;
          assert(cells.some(c=>c.cell_type==='markdown'&&c.source.join('').includes(`id="${anchor}"`)),href);
        }
      }
      for(const id of ids){
        await page.locator(`.section-nav a[href="#${slug}/${id}"]`).click();
        assert.equal(new URL(page.url()).hash,`#${slug}/${id}`);
        await page.waitForFunction(id=>{
          const active=document.querySelector('.section-nav .active-section');
          return active?.hash.endsWith('/'+id) && [...document.querySelectorAll('.subsection-links')]
            .every(group=>(group.getClientRects().length>0)===(group.previousElementSibling===active));
        },id);
      }
    }
    await page.goto(url+'#conclusion/section-results');await page.waitForSelector('#section-findings');
    assert.equal(new URL(page.url()).hash,'#findings/section-findings');
    await page.goto(url+'#regression/section-code');await page.waitForSelector('#section-overview');
    assert.equal(new URL(page.url()).hash,'#regression/section-code');
    assert.deepEqual(errors,[]);
    console.log('Story, responsive layouts, lazy loading, caching, failure/retry, references and aliases passed');
  }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
