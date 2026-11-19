"""Reproduce the July 2023 county metro classification used for Question 6."""

from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
from zipfile import ZipFile

import pandas as pd
import requests


ROOT = Path(__file__).resolve().parents[1]
BASE = 'https://www2.census.gov/'
SOURCES = {
    'delineation': {
        'url': BASE + 'programs-surveys/metro-micro/geographies/reference-files/2023/delineation-files/list1_2023.xlsx',
        'sha256': '952c4b1e78acbb54e6ec9412434b7602fedacbf021736351a63c181bdb753629',
    },
    'gazetteer': {
        'url': BASE + 'geo/docs/maps-data/data/gazetteer/2023_Gazetteer/2023_Gaz_counties_national.zip',
        'sha256': '919df59ba90759cce85468c0337e898e4b39c08eaffce86ddd88fa41f1f7f0c8',
    },
}


def verified_source(key):
    source = SOURCES[key]
    response = requests.get(source['url'], timeout=90)
    response.raise_for_status()
    if sha256(response.content).hexdigest() != source['sha256']:
        raise ValueError(f'{key}: downloaded source differs from the reviewed 2023 release')
    return BytesIO(response.content)


def main():
    area_column = 'Metropolitan/Micropolitan Statistical Area'
    members = pd.read_excel(verified_source('delineation'), header=2, dtype=str)
    # Footnotes follow the component rows and have no county code.
    members = members.loc[members['FIPS County Code'].notna()].copy()
    members['county_fips'] = members['FIPS State Code'] + members['FIPS County Code']
    members['area_type'] = members[area_column].map({
        'Metropolitan Statistical Area': 'Metropolitan',
        'Micropolitan Statistical Area': 'Micropolitan',
    })
    if members['area_type'].isna().any() or not members.county_fips.str.fullmatch(r'[0-9]{5}').all():
        raise ValueError('Unrecognized county component in the July 2023 delineation')
    with ZipFile(verified_source('gazetteer')) as archive:
        with archive.open('2023_Gaz_counties_national.txt') as gazetteer:
            counties = pd.read_csv(gazetteer, sep='\t', encoding='latin1', dtype=str,
                                   usecols=['GEOID', 'USPS']).rename(columns={'GEOID': 'county_fips'})
    if not set(members.county_fips) <= set(counties.county_fips):
        raise ValueError('CBSA member absent from the county gazetteer')
    crosswalk = counties.merge(members[['county_fips', 'area_type']], how='left',
                               on='county_fips', validate='one_to_one')
    crosswalk = crosswalk.loc[crosswalk.USPS.ne('PR'), ['county_fips', 'area_type']].copy()
    crosswalk['area_type'] = crosswalk.area_type.fillna('Outside CBSA')
    crosswalk['metro'] = crosswalk.area_type.eq('Metropolitan').astype(int)
    destination = ROOT / 'docs/county-metro-2023.csv'
    crosswalk.sort_values('county_fips').to_csv(destination, index=False, lineterminator='\n')
    provenance = {
        'vintage': 'July 2023 OMB delineations (Bulletin 23-01)',
        'scope': '2023 Census county equivalents in the 50 states and DC',
        'sources': SOURCES,
        'classification': 'Gazetteer counties absent from the delineation are outside CBSAs. Micropolitan and outside-CBSA counties have metro=0.',
        'county_counts': crosswalk.area_type.value_counts().to_dict(),
        'csv_sha256': sha256(destination.read_bytes()).hexdigest(),
    }
    (ROOT / 'docs/county-metro-2023-provenance.json').write_text(
        json.dumps(provenance, indent=2) + '\n', encoding='utf-8')
    print(f'Wrote {len(crosswalk):,} county designations to {destination}')


if __name__ == '__main__':
    main()
