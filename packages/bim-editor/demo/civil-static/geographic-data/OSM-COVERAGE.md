# OpenStreetMap coverage for Civil route studies

Data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
The derived vector, building and grid datasets here are available under the
[Open Database Licence 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
Keep the attribution visible. The data remains separate from application code
and from the model of proposed works.

## What is covered

- **Chesterfield–Staveley** uses the example's 8.2 km by 6 km terrain grid.
  The context file contains 9,544 tagged features, including road and path
  lines, railway, water, mapped power assets and pipelines, woodland,
  agriculture, parks and developed land. The buildings file contains 14,907
  footprints wholly inside the study. The bounds in WGS84 longitude and
  latitude are approximately [−1.446177, 53.235375, −1.322890, 53.289334].
- **Birmingham–Leeds** uses the straight study axis from [−1.890, 52.478]
  to [−1.548, 53.795]. The context file contains 20,441 features within
  4.5 km of that axis. These include selected main roads, railways, rivers
  and canals, mapped power lines, substations and pipelines, development,
  woodland and protected areas. Small polygons under roughly 4,000 m² are
  generally omitted except for power and boundary features.
- **Birmingham–Leeds buildings** use a narrower band of 1.5 km either side of
  that axis. The first 30 files cover strips of approximately 5 km each, ordered
  south to north. The 98,988 distinct building features are assigned by the
  centre of the footprint's bounding box. Each tile's WGS84 bounds enclose
  its actual geometry, which can extend beyond its strip. The 2,479 features
  cached within 1 km of either terminal are a subset of these buildings.
  They must not be counted twice.
- **Additional route sections** use 95 files with 105,116 additional buildings.
  The default Balanced, Environment-led and Geometry-led example routes were
  generated using the full regional screening grid. We selected 100 m cells
  whose centres fall within approximately 850 m of these lines, including
  footprints by bounding-box centre. Features already in the direct-axis
  files are excluded by OSM type and ID. There are 204,104 unique building
  features across all 125 indexed files. Sections stream from the test bed
  on request. An empty section can indicate sparse mapping, an unbuilt area
  or a location outside the available detailed data.
- **The 500 m rail screening grid** covers the entire 127 × 374 study area,
  approximately 63.5 by 187 km. All 47,498 cells were checked against 14
  regional extracts. The outside edges in WGS84 are approximately
  [−2.193566, 52.295888, −1.241643, 53.977617]. The grid has 47,446 cells
  with at least one selected mapped class. The remaining 52 cells
  have no selected class and carry no assurance of clearance.
- The grid is ordered west to east then south to north. A building is counted
  once in the cell containing the centre of its bounding box. There are
  2,628,392 distinct building features in 30,689 occupied cells. The spatial
  mask additionally records classes intersecting each cell. It covers
  agriculture or grass (bit 1), woodland (2), built-up (3), water or wetland (4),
  protected land or parks (5), housing (7), industrial (8), commercial (9),
  road and path (10), railway (11) and mapped utility features (12).
  Multiple classes can overlap. Broad screening at this scale cannot resolve
  individual crossings, distances, land take, utility ownership or clearances.

Regenerating with different constraints or editing an option can move the
route beyond the available detailed footprints. Grid screening still applies.
The study is illustrative and does not represent the official HS2 alignment.
OpenStreetMap is incomplete and individual features may predate the extract.
The regional boundaries have small gaps and overlaps. Missing building,
utility or designation data does not establish clearance. Only 357 buildings
in the direct-axis tiles carry a height tag. None in the Chesterfield extract
do. Where the viewer estimates heights, use them only for context.
All features need verification before engineering use.

## Sources and processing

The regional extracts below were obtained from Geofabrik on 1 January 2027.
Each PBF matched the provider's checksum for the 31 December 2026 snapshot.

- [Derbyshire](https://download.geofabrik.de/europe/united-kingdom/england/derbyshire/derbyshire-261231.osm.pbf)
- [West Midlands](https://download.geofabrik.de/europe/united-kingdom/england/west-midlands/west-midlands-261231.osm.pbf)
- [Staffordshire](https://download.geofabrik.de/europe/united-kingdom/england/staffordshire/staffordshire-261231.osm.pbf)
- [South Yorkshire](https://download.geofabrik.de/europe/united-kingdom/england/south-yorkshire/south-yorkshire-261231.osm.pbf)
- [West Yorkshire](https://download.geofabrik.de/europe/united-kingdom/england/west-yorkshire/west-yorkshire-261231.osm.pbf)
- [Cheshire](https://download.geofabrik.de/europe/united-kingdom/england/cheshire/cheshire-261231.osm.pbf)
- [Greater Manchester](https://download.geofabrik.de/europe/united-kingdom/england/greater-manchester/greater-manchester-261231.osm.pbf)
- [Lancashire](https://download.geofabrik.de/europe/united-kingdom/england/lancashire/lancashire-261231.osm.pbf)
- [Leicestershire](https://download.geofabrik.de/europe/united-kingdom/england/leicestershire/leicestershire-261231.osm.pbf)
- [North Yorkshire](https://download.geofabrik.de/europe/united-kingdom/england/north-yorkshire/north-yorkshire-261231.osm.pbf)
- [Northamptonshire](https://download.geofabrik.de/europe/united-kingdom/england/northamptonshire/northamptonshire-261231.osm.pbf)
- [Nottinghamshire](https://download.geofabrik.de/europe/united-kingdom/england/nottinghamshire/nottinghamshire-261231.osm.pbf)
- [Warwickshire](https://download.geofabrik.de/europe/united-kingdom/england/warwickshire/warwickshire-261231.osm.pbf)
- [Worcestershire](https://download.geofabrik.de/europe/united-kingdom/england/worcestershire/worcestershire-261231.osm.pbf)

For the coarse grid, GDAL streamed OSM features from all 14 PBFs. The
screening calculation marked cells touched by selected points and edges
and filled polygon interiors using an even-odd scanline. Footprint counts
were reconciled against complete building extracts by OSM type and ID.
Incomplete rings and unmapped features may be omitted. Regional overlaps
are combined with a bitwise union and do not multiply class weights.

GDAL assembled OSM ways and multipolygons. The extracts retain OSM IDs and
selected tags. Invalid geometries, incomplete rings and non-building roof
outlines were excluded. Features repeated between counties were deduplicated
by OSM type and identifier. Context geometry was clipped and simplified with
a tolerance of 0.000004° for the road study and 0.00009° for the rail study.
Building geometry was retained without this simplification. WGS84 coordinates
were rounded to six decimal places. Files ending in .geojson.gz are
gzip-compressed GeoJSON FeatureCollections. No raster map tiles are included.
