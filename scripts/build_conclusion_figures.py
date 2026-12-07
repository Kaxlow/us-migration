"""Render the two plain-language charts from the website's published county evidence."""
import json
from pathlib import Path

import matplotlib.pyplot as plt
from matplotlib.ticker import StrMethodFormatter

SITE = Path(__file__).resolve().parents[1] / 'website'


def movement_chart(name, title, unit, groups, arrivals, departures, number_format):
    fig, ax = plt.subplots(figsize=(8, 3.4), layout='constrained')
    for shift, values, label, color in [
        (-.18, arrivals, 'Moved in', '#3d7067'), (.18, departures, 'Moved away', '#a45d37')
    ]:
        bars = ax.barh([i + shift for i in range(len(groups))], values, height=.30,
                       color=color, label=label)
        ax.bar_label(bars, labels=[format(v, number_format) for v in values], padding=4)
    ax.set(yticks=range(len(groups)), yticklabels=groups, xlabel=unit, title=title)
    ax.invert_yaxis()
    ax.set_xlim(0, 1.22 * max(*arrivals, *departures))
    ax.xaxis.set_major_formatter(StrMethodFormatter('{x:,.0f}'))
    ax.legend(loc='upper center', bbox_to_anchor=(.5, -.22), ncol=2, frameon=False)
    ax.spines[['top', 'right', 'left']].set_visible(False)
    folder = SITE/'assets'/'conclusion'
    folder.mkdir(exist_ok=True)
    fig.savefig(folder/(name+'.png'), dpi=145)
    plt.close(fig)


def main():
    exploration = json.loads((SITE/'data/exploration/analysis.json').read_text(encoding='utf-8'))
    counties = {r['county_fips']: r for r in exploration['countRankings']}
    examples = [counties[key] for key in ['06037', '48339']]
    movement_chart('arrivals-departures', 'Two counties, two different balances',
                   'People moving between U.S. counties, 2023',
                   ['Los Angeles County, CA', 'Montgomery County, TX'],
                   [r['inflow_individuals'] for r in examples],
                   [r['outflow_individuals'] for r in examples], ',.0f')
    clustering = json.loads((SITE/'data/clustering/clustering.json').read_text(encoding='utf-8'))
    groups = sorted((r for r in clustering['conclusion_table'] if r['Method'] == 'K-means'
                     and r['View'] == 'Characteristics'), key=lambda r: r['Inflow Median'], reverse=True)
    movement_chart('county-profiles', 'Higher-cost counties saw more moves in both directions',
                   'Typical number of movers per 1,000 residents, 2023',
                   ['Higher-cost group', 'Lower-cost group'],
                   [r['Inflow Median'] for r in groups], [r['Outflow Median'] for r in groups], '.1f')


if __name__ == '__main__':
    main()
