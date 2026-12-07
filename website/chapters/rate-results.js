import {resultTable} from './components.js?v=boosting-1';

const targets = {net:'Signed net migration', inflow:'Inflow', outflow:'Outflow'};

export function rateTables(models) {
  const accuracy = [], contributions = [];
  for (const [name, rates] of models) {
    const full = rates.scores.filter(row => row.omitted === 'Full');
    for (const row of full) {
      accuracy.push([name, targets[row.outcome], row.rmse.toFixed(2),
        row.baseline_rmse.toFixed(2), row.r2.toFixed(3)]);
    }
    for (const group of Object.keys(rates.groups)) {
      const scores = rates.scores.filter(row => row.omitted === group);
      contributions.push([name, group, ...Object.keys(targets).map(outcome => {
        const {delta_rmse} = scores.find(row => row.outcome === outcome);
        return (delta_rmse > 0 ? '+' : '') + delta_rmse.toFixed(3);
      })]);
    }
  }
  return `<p>Each prediction is a rate in people per 1,000 residents. A net rate of −5 means five more people left than arrived per 1,000. The benchmark predicts the average rate in the training counties. Lower root mean squared error (RMSE) means closer predictions, with larger misses carrying more weight. R² measures the fraction of variation explained across the ${models[0][1].test_count} held-out counties in 2023.</p>`
    + resultTable(['Model','Rate','Test RMSE','Training-mean benchmark RMSE','Test R²'], accuracy)
    + '<h4>How much does error change when a group is omitted?</h4><p>Each row shows test RMSE with one group omitted minus RMSE with all 13 characteristics. Positive values count the extra error per 1,000 residents when that group is unavailable. A negative value means the reduced model predicted slightly better on these counties.</p>'
    + resultTable(['Model','Group omitted',...Object.values(targets)], contributions);
}
