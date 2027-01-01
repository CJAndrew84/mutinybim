# Building samples at the two demonstrator starts

Data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
The two derived GeoJSON datasets in this directory are distributed under the
[Open Database Licence 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
Anyone receiving the files can reuse them under that licence. Keep the
attribution visible when displaying them. The datasets remain separate from the
application code and from the project and its proposed works.

## Sources and coverage

Both extracts were retrieved on 1 January 2027 from the OpenStreetMap map API.
The query areas and selected bounds use longitude, latitude in WGS84 degrees,
ordered west, south, east, north.

- [Chesterfield–Staveley source](https://api.openstreetmap.org/api/0.6/map.json?bbox=-1.419,53.251,-1.413,53.255)
  was cropped to [-1.418907, 53.251726, -1.413307, 53.254996] around the
  start at [-1.416107, 53.253361]. There are 159 footprints. One has level
  data and the remaining 158 have no height or level tags.
- [HS2 Birmingham source](https://api.openstreetmap.org/api/0.6/map.json?bbox=-1.894,52.474,-1.886,52.482)
  covers [-1.894, 52.474, -1.886, 52.482] around the start at [-1.890, 52.478].
  Of 147 footprints, 26 have tagged heights, 16 have levels alone and 105
  have neither.

## Extraction and assumptions

The extracts retain complete closed building ways inside each selected area.
Their node coordinates form counterclockwise exterior rings. Ways in building
multipolygon relations, zero-area rings, and ways tagged no, demolished, razed,
construction, viaduct or roof were excluded. Only the way identifier, geometry,
building category, height and building:levels tags were retained. Individual
source edits may precede the date of retrieval.

These small samples do not cover entire routes. The renderer estimates a height
of 3 metres per level or assumes 6 metres where both measurements are absent.
Ground is interpolated from the corresponding study terrain. The shapes and
heights are for visual context and provide no assurance of building clearance.
