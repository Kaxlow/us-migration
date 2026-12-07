import {base,esc,fmt} from '../shared.js';
const notebookAnchor=anchor=>anchor.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
/* Shared analysis prose and figures; numeric findings come from the executed notebooks. */
export const analysisSection = (id, title, html) =>
  `<section class="section"><h2 id="section-${id}">${title}</h2>${html}</section>`;
export function analysisFigure(topic, file, caption) {
  const url=`assets/${topic}/${file}.png`;
  return `<figure class="chart-card analysis-figure"><a href="${url}"><img loading="lazy" src="${url}" alt="${esc(caption)}"></a><figcaption class="caption">${esc(caption)}</figcaption></figure>`;
}

export function resultFigure(name, title, caption, notebook, anchor) {
  if(!name.includes('sample'))return `<figure class="chart-card interactive-result" id="${name}" data-analysis-chart="${name}"><h3 class="visualization-title">${title}</h3><div class="interactive-body"></div><figcaption class="caption">${caption} <a href="${base}notebooks/${notebook}.ipynb#${notebookAnchor(anchor)}">Notebook code ↗</a></figcaption></figure>`;
  return `<figure class="chart-card analysis-figure"><a href="assets/${name.startsWith('pca-')?'pca':'clustering'}/${name}.png" aria-label="Open full-size ${esc(title)}"><img loading="lazy" width="1904" height="432" src="assets/${name.startsWith('pca-')?'pca':'clustering'}/${name}.png" alt="${esc(title + '. ' + caption)}"></a><figcaption class="caption">${caption} <a href="${base}notebooks/${notebook}.ipynb#${notebookAnchor(anchor)}">Notebook code ↗</a></figcaption></figure>`;
}
export function questionAnswer(intro, number, answer) {
  return `<div class="question-answer"><div class="question"><b>${String(number).padStart(2,'0')}</b><span>${esc(intro.questions[number-1].text)}</span></div><span class="answer-arrow" aria-hidden="true">→</span><div class="answer-card"><h3>What the results show</h3>${answer}</div></div>`;
}
export function resultTable(headers, rows) {
  return `<div class="table-scroll analysis-table" tabindex="0" aria-label="Scrollable results table"><table><thead><tr>${headers.map(h=>`<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(v=>`<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
export function resultDownload(file, label, topic=file.startsWith('pca-')?'pca':'clustering') {return `<a href="data/${topic}/${file}" download>${label} ↓</a>`;}
export function notebookLinks(notebook, links) {
  return `<div class="prose analysis-prose"><p>The executed Python notebook includes the preparation steps, estimator code, figures, checks and interpretation. Each link opens the corresponding notebook section in the project repository on GitHub.</p><ul class="analysis-code-links">${links.map(([anchor,label])=>`<li><a href="${base}notebooks/${notebook}.ipynb#${notebookAnchor(anchor)}">${label} ↗</a></li>`).join('')}</ul><p><a href="${base}src/us_migration/unsupervised.py">Shared input validation and image export helpers</a> · <a href="${base}docs/workflow.md#3-execute-and-inspect-the-notebooks">Manual Jupyter workflow</a> · <a href="${base}docs/methodology.md#clustering-and-pca">Reproduction and methodology</a></p></div>`;
}
export function cohortPreparation(d, pca=false) {
  const book=pca?'pca':'clustering', prefix=pca?'pca-sample':'clustering-characteristics-sample';
  return `<div class="prose analysis-prose"><p>One row represents one eligible county in <strong>${d.year}</strong>. The analysis uses ${fmt(d.counties)} counties from the validated dataset, excluding Alaska and Connecticut’s state-level substitutes. This is a common-year, equally weighted county comparison, not a pooled county-year model. ACS characteristics describe the five-year window ending in ${d.year}; IRS flows describe an interval ending in ${d.year}.</p><p>The 13 inputs cover population, age, household income, home value, rent, poverty, unemployment, vacancy, homeownership, education, FEMA incidents, precipitation and temperature. Population and monetary values use log10 transforms; incident counts use log1p. Every transformed column is standardized to mean zero and standard deviation one. Sample column names omit physical units and percentage suffixes because z-scores are dimensionless. This reduces differences in scale while retaining unusual counties.</p><p>Only finite numeric measurements enter the model. IDs, names, years, existing categories and imputation flags stay outside it. <strong>Migration is excluded from the characteristic matrix${pca?' and PCA fitting':''}.</strong> No extra imputation is performed: ${fmt(d.imputed_counties)} counties inherit imputed predictors, and ${fmt(d.outlier_flagged_counties)} migration outlier flags are retained. The feature set includes related housing and economic variables, so that domain may have more influence.</p>${pca?'':`<p>A separate migration matrix contains only standardized inflow and outflow rates per 1,000 ACS residents. Net rate is their exact difference and is not added as a redundant third feature. These two analyses use the same counties but are fitted independently.</p>`}<p>The images below are rendered from the numeric DataFrames displayed in the notebook. Each shows the first five rows in FIPS order; downloadable samples contain 20 rows. County keys are supplied separately and are never model inputs.</p></div>
  <div class="analysis-samples">${resultFigure(prefix+'-a','Model input sample · columns 1–7','Standardized numeric features. Values are rounded for this image; CSVs retain precision.',book,'Data-preparation')}${resultFigure(prefix+'-b','Model input sample · columns 8–13','The same five counties, with the remaining characteristic inputs.',book,'Data-preparation')}${pca?'':resultFigure('clustering-migration-sample','Migration input sample','Standardized inflow and outflow rates; names and outcome categories are excluded.',book,'Data-preparation')}</div>
  <p class="analysis-downloads">${resultDownload(pca?'pca-standardized-sample.csv':'characteristics-standardized-sample.csv','Download numeric characteristic sample')}${pca?'':` · ${resultDownload('migration-standardized-sample.csv','Download numeric migration sample')}`} · ${resultDownload('sample-row-keys.csv','Separate row keys',pca?'pca':'clustering')}</p>`;
}

export function conclusionProse(sections) {
  return `<div class="prose analysis-prose">${sections.map(s=>`${s.title?`<h3>${esc(s.title)}</h3>`:''}${s.paragraphs.map(p=>`<p>${esc(p)}</p>`).join('')}`).join('')}</div>`;
}
