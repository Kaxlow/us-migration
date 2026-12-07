import {Plotly} from './vendor.js';
import {chapters,datasets} from './chapters/index.js?v=task-results';
import {esc} from './shared.js';

const main=document.getElementById('main');
const nav=document.getElementById('navigation');
const data={};
let activeChapter, cleanup, routeVersion=0;
const requests=new Map();
async function loadDataset(key){
  if(Object.hasOwn(data,key))return data[key];
  if(!requests.has(key))requests.set(key,fetch('data/'+datasets[key]).then(r=>{if(!r.ok)throw Error(datasets[key]+' could not be loaded');return r.json();}).then(value=>data[key]=value).catch(error=>{requests.delete(key);throw error;}));
  return requests.get(key);
}
const chapterViews=new Map();
history.scrollRestoration='manual';
let restoring=false;
function savePosition(){if(!restoring)history.replaceState({...history.state,scrollY:window.scrollY},'');}
let sectionFrame;
window.addEventListener('scroll',()=>{savePosition();if(!sectionFrame)sectionFrame=requestAnimationFrame(()=>{sectionFrame=null;highlightSection();});},{passive:true});
const outlines = new WeakMap();
let anchorPosition;
function buildSectionNav(chapter, headings) {
  const sidebar = main.querySelector('.section-nav');
  const makeLink = heading => {
    const link = document.createElement('a');
    link.href = '#' + chapter.slug + '/' + heading.id;
    link.textContent = heading.dataset.navLabel || heading.textContent.trim();
    return link;
  };
  sidebar.innerHTML = '<span>On this page</span>';
  const outline = headings.map(heading => {
    const link = makeLink(heading);
    sidebar.append(link);
    const group = document.createElement('div');
    group.className = 'subsection-links';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-labelledby', heading.id);
    group.hidden = true;
    const children = [];
    for (const sub of heading.parentElement.querySelectorAll('h3, h4')) {
      const edaFigure = heading.id === 'section-eda-findings' && sub.matches('.visualization-title');
      if (!edaFigure && sub.closest('figure, .chart-card, .map-card, button, [aria-live]')) continue;
      if (!sub.id) {
        const slug = sub.textContent.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        const base = heading.id + '-' + slug;
        let id = base;
        for (let n = 2; document.getElementById(id); n++) id = base + '-' + n;
        sub.id = id;
      }
      // Keep detail headings addressable, with one sidebar link per results task.
      if (sub.matches('.result-task h4')) continue;
      if (heading.id === 'section-eda-findings' && sub.matches('h4')) continue;
      const subLink = makeLink(sub);
      if (edaFigure && sub.closest('#migration-map')) {
        new MutationObserver(() => { subLink.textContent = sub.textContent; })
          .observe(sub, {childList: true, characterData: true, subtree: true});
      }
      group.append(subLink);
      children.push({heading: sub, link: subLink});
    }
    if (children.length) sidebar.append(group);
    return {heading, link, group, children};
  });
  outlines.set(sidebar, outline);
}
function highlightSection(){
  const sidebar = main.querySelector('.section-nav');
  const outline = outlines.get(sidebar);
  if (!outline?.length) return;
  const threshold = main.querySelector('.chapter-title').getBoundingClientRect().bottom + 24;
  const reached = item => item.heading.getClientRects().length && item.heading.getBoundingClientRect().top <= threshold;
  const atEnd = window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
  if (anchorPosition && window.scrollY !== anchorPosition.y) anchorPosition = null;
  const anchor = anchorPosition?.target;
  const anchoredSection = anchor && outline.find(item => item.heading.parentElement.contains(anchor));
  const section = anchoredSection || (atEnd ? outline.at(-1) : outline.findLast(reached) || outline[0]);
  const child = section.heading === anchor ? null
    : section.children.find(item => item.heading === anchor) || section.children.findLast(reached);
  const current = child?.link || section.link;
  for (const item of outline) {
    item.group.hidden = item !== section;
    item.link.classList.toggle('active-section', item === section);
  }
  const previous = sidebar.querySelector('[aria-current]');
  if (previous !== current) {
    previous?.removeAttribute('aria-current');
    current.setAttribute('aria-current', 'location');
    const box = sidebar.getBoundingClientRect(), target = current.getBoundingClientRect();
    if (target.top < box.top) sidebar.scrollTop += target.top - box.top;
    else if (target.bottom > box.bottom) sidebar.scrollTop += target.bottom - box.bottom;
  }
}
document.addEventListener('click',event=>{
  const link=event.target.closest('a[href^="#"]');
  if(!link||link.hash==='#main'||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  event.preventDefault();savePosition();history.pushState({},'',link.hash);route();
});
window.addEventListener('popstate',()=>{
  const position=history.state?.scrollY;
  restoring=true;route(position).finally(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{restoring=false;})));
});
nav.innerHTML=['Overview','Data & Methods','Analyses','Findings'].map(group=>{
  const links=chapters.filter(c=>c.group===group).map(c=>`<a href="#${c.slug}" data-status="${c.status}">${c.title}</a>`).join('');
  return `<div class="nav-group"><span class="nav-group-label">${group}</span>${links}</div>`;
}).join('');

async function render(chapter) {
  // Keep mounted chapter nodes and control state for history traversal. Rebuilding
  // async charts here changes page height underneath a restored scroll position.
  if(activeChapter)chapterViews.set(activeChapter,{nodes:[...main.childNodes],cleanup});
  activeChapter=chapter;
  nav.querySelectorAll('a').forEach(a=>{
    if(a.hash===`#${chapter.slug}`)a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  });
  document.title=`Do County Characteristics Explain Migration Flows? | ${chapter.title}`;
  const previous=chapterViews.get(chapter);
  const pending=previous?.nodes.some(node=>node.querySelector?.('[data-analysis-chart] .interactive-body:empty')||node.querySelector?.('#cluster-map')&&!node.querySelector('#cluster-map .county'));
  if(previous&&!pending){main.replaceChildren(...previous.nodes);cleanup=previous.cleanup;updateStickyOffsets();return;}
  main.innerHTML=`<h1 class="chapter-title">${chapter.heading}</h1><div class="chapter-layout"><nav class="section-nav" aria-label="${esc(chapter.title)} sections"></nav><div class="chapter-content">${chapter.render(data)}</div></div>`;
  arrangeSections(chapter);
  const headings=[...main.querySelectorAll('.chapter-content > .section > h2')];
  headings.forEach(heading=>{
    if(!heading.id)throw Error('Chapter section needs an explicit stable ID');
    heading.classList.add('section-title');
  });
  buildSectionNav(chapter, headings);
  linkResearchQuestions();
  main.querySelectorAll('a[href]').forEach(link=>{
    if(!link.getAttribute('href').startsWith('#')){link.target='_blank';link.rel='noopener noreferrer';}
  });
  cleanup=await chapter.init(data);
  updateStickyOffsets();
}

// Link narrative references, including text interpolated from exported findings.
function linkResearchQuestions(){
  const walker=document.createTreeWalker(main.querySelector('.chapter-content'),NodeFilter.SHOW_TEXT);
  const nodes=[];
  while(walker.nextNode())if(!walker.currentNode.parentElement.closest('a,script,style'))nodes.push(walker.currentNode);
  for(const node of nodes){
    const pattern=/\bQuestion(?:s)?\s+(?:10|[1-9])(?:\s*(?:,|and|&|–|-)\s*(?:10|[1-9]))*\b|\b(?:10|ten) research questions\b/gi;
    if(!pattern.test(node.textContent))continue;
    pattern.lastIndex=0;
    const fragment=document.createDocumentFragment();let offset=0;
    for(const match of node.textContent.matchAll(pattern)){
      fragment.append(node.textContent.slice(offset,match.index));
      const a=document.createElement('a');a.href='#introduction/section-research-framework';a.textContent=match[0];fragment.append(a);
      offset=match.index+match[0].length;
    }
    fragment.append(node.textContent.slice(offset));node.replaceWith(fragment);
  }
}
function scrollToSection(){
  const id=location.hash.slice(1).split('/')[1]||main.querySelector('.section-title')?.id;
  requestAnimationFrame(()=>{
    updateStickyOffsets();
    const target=document.getElementById(id);
    if(target){const detail=target.parentElement.querySelector(':scope > details.supporting-detail');if(detail)detail.open=true;for(let node=target.parentElement;node&&node!==main;node=node.parentElement)if(node.tagName==='DETAILS')node.open=true;target.scrollIntoView({block:'start'});if(location.hash.includes('/')){target.setAttribute('tabindex','-1');target.focus({preventScroll:true});}}
    anchorPosition = target && {target, y: window.scrollY};
    highlightSection();
  });
}
const aliases={gradientboosting:{'section-data':'section-data-prep'},xgboost:{'section-data':'section-data-prep'},findings:{'section-overview':'section-findings','section-data':'section-limitations','section-code':'section-limitations','section-results':'section-findings'},regression:{'section-data':'section-data-prep'},adaboost:{'section-data':'section-data-prep'}};
async function route(position){
  const version=++routeVersion;
  anchorPosition = null;
  if(location.hash==='#main')return;
  let slug=location.hash.slice(1).split('/')[0];
  const legacySection=location.hash.split('/')[1];
  if(slug==='conclusion' && legacySection?.startsWith('section-') && !legacySection.startsWith('section-community-story')){
    slug='findings'; history.replaceState(history.state,'','#findings/'+legacySection);
  }
  const chapter=chapters.find(c=>c.slug===slug)||chapters[0];
  const requested=location.hash.split('/')[1];
  const alias=aliases[chapter.slug]?.[requested];
  if(alias)history.replaceState(history.state,'','#'+chapter.slug+'/'+alias);
  main.setAttribute('aria-busy','true');
  try{
    await Promise.all(chapter.datasets.map(loadDataset));
    if(version!==routeVersion)return;
    if(chapter!==activeChapter)await render(chapter);
    if(version!==routeVersion)return;
    if(typeof position==='number')requestAnimationFrame(()=>{updateStickyOffsets();window.scrollTo(0,position);highlightSection();});
    else scrollToSection();
  }catch(error){
    if(version!==routeVersion)return;
    if(activeChapter===chapter){cleanup?.();chapterViews.delete(chapter);}
    else if(activeChapter)chapterViews.set(activeChapter,{nodes:[...main.childNodes],cleanup});
    activeChapter=null;cleanup=null;
    main.innerHTML=`<h1 class="chapter-title">${esc(chapter.title)}</h1><section class="loading" role="alert"><h2>This chapter could not load</h2><p>${esc(error.message)}</p><button id="retry-chapter">Try again</button><p><a href="#introduction">Return to Overview</a></p></section>`;
    main.querySelector('#retry-chapter').addEventListener('click',()=>route(position));
  }finally{if(version===routeVersion)main.removeAttribute('aria-busy');}
}

function overviewAnswers(slug, bundle){
  const percent = value => (100 * value).toFixed(1) + '%';
  const outcomes = ['inflow', 'outflow', 'net'];
  if(slug === 'naivebayes' || slug === 'dectrees'){
    const accuracies = outcomes.map(outcome => percent(bundle.tasks[outcome].model.accuracy));
    const recalls = ['inflow', 'outflow'].map(outcome =>
      percent(bundle.tasks[outcome].model.classification_report.Medium.recall));
    return [`On the same ${bundle.tasks.net.test_count} held-out counties, accuracy was ${accuracies[0]} for inflow intensity, ${accuracies[1]} for outflow intensity and ${accuracies[2]} for net direction. The middle intensity class was hardest to identify. The model recognized ${recalls[0]} of medium-inflow counties and ${recalls[1]} of medium-outflow counties.`];
  }
  if(slug === 'regression'){
    const changes = outcomes.map(outcome => Math.abs(bundle.tasks[outcome].cv_gain));
    return [`Adding median age and bachelor’s attainment to the other predictors changed validation macro-F1 across the three outcomes. The largest absolute change was ${Math.max(...changes).toFixed(3)}. In the affordability model, higher rent relative to income was associated with lower fitted net migration in metro counties and higher fitted net migration in nonmetro counties, holding home value relative to income fixed. The model explained ${percent(bundle.linear.net.r2)} of the variation in held-out net rates.`];
  }
  if(slug === 'adaboost'){
    const gains = outcomes.map(outcome => bundle.tasks[outcome].cv_gain.toFixed(3));
    return [`Adding FEMA incident counts, annual precipitation and temperature together improved validation macro-F1 by ${gains[0]} for inflow intensity, ${gains[1]} for outflow intensity and ${gains[2]} for net direction. These gains measure the three predictors’ combined contribution to classification in 2023.`];
  }
  if(['gradientboosting','xgboost'].includes(slug)){
    const scores = outcomes.map(o=>percent(bundle.tasks[o].model.accuracy));
    return [`On the same ${bundle.tasks.net.test_count} held-out counties, accuracy was ${scores[0]} for inflow intensity, ${scores[1]} for outflow intensity and ${scores[2]} for net direction.`,
      'With all 13 characteristics, test RMSE per 1,000 residents was '+bundle.rates.scores.filter(row=>row.omitted==='Full').map(row=>row.rmse.toFixed(2)+' for '+row.outcome).join(', ')+'.'];
  }
  return bundle.conclusions.slice(0, slug === 'clustering' ? 2 : 1);
}

function arrangeSections(chapter){
  const content=main.querySelector('.chapter-content');
  const sections=[...content.children];
  const byId=id=>sections.find(s=>s.querySelector(':scope > h2')?.id===id);
  if(chapter.group==='Analyses'){
    const overview=byId('section-overview');
    const bundle=data[chapter.datasets[0]];
    const sentences=overviewAnswers(chapter.slug,bundle);
    const question=bundle.narrative?.Overview[0] ?? {clustering:'Can county profiles reveal different migration patterns?',pca:'Which dimensions summarize county characteristics?',naivebayes:'How accurately does Naive Bayes classify inflow, outflow, and net direction?',dectrees:'How accurately do decision trees classify inflow, outflow, and net direction?',regression:'How do age and education relate to migration classes, and how does the relationship between housing affordability and migration vary by metro status?',adaboost:'What do environmental measures add to migration classification?'}[chapter.slug];
    if(!['naivebayes','dectrees'].includes(chapter.slug)){
      overview.querySelector('.analysis-prose')?.insertAdjacentHTML('beforebegin','<h3>How the method works</h3>');
    }
    overview.querySelector('h2').insertAdjacentHTML('afterend',`<div class="prose chapter-answer"><p class="study-question">${esc(question)}</p>${sentences.map(t=>`<p>${esc(t)}</p>`).join('')}</div>`);
    for(const id of ['section-overview','section-data-prep','section-code','section-results','section-conclusions']){
      const section=byId(id);if(section)content.append(section);
    }
  }else if(chapter.slug==='data-prep-eda'){
    for(const id of ['section-eda-findings','section-data-sources','section-data-cleaning'])content.append(byId(id));

  }
}
main.addEventListener('toggle',()=>{updateStickyOffsets();window.dispatchEvent(new Event('resize'));},true);
window.addEventListener('pagehide',()=>{cleanup?.();for(const [chapter,view] of chapterViews)if(chapter!==activeChapter)view.cleanup?.();});
function updateStickyOffsets(){
  document.documentElement.style.setProperty('--masthead-height',document.querySelector('.site-masthead').getBoundingClientRect().height+'px');
  document.documentElement.style.setProperty('--chapter-height',(main.querySelector('.chapter-title')?.getBoundingClientRect().height||0)+'px');
  fitFigures();
}
function fitFigures(){
  const chrome=document.querySelector('.site-masthead').getBoundingClientRect().height+(main.querySelector('.chapter-title')?.getBoundingClientRect().height||0);
  const available=window.innerHeight-chrome-36;
  main.querySelectorAll('.chart-card,.map-card').forEach(card=>{
    if(card.closest('.chart-card')!==card&&card.closest('.chart-card'))return;
    const plot=card.querySelector('.chart,svg,img');if(!plot)return;
    const overhead=card.getBoundingClientRect().height-plot.getBoundingClientRect().height;
    const limit=Math.max(80,Math.floor(available-overhead));
    if(plot.style.maxHeight!==limit+'px')plot.style.maxHeight=limit+'px';
  });
}
new ResizeObserver(fitFigures).observe(main);
new ResizeObserver(updateStickyOffsets).observe(document.querySelector('.site-masthead'));
window.addEventListener('resize',updateStickyOffsets);
document.fonts.ready.then(updateStickyOffsets);
window.addEventListener('hashchange',()=>{if(!restoring)route();});
route();
