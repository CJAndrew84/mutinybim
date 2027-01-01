import { readAlignFinderEvidence, readAlignFinderEstimate } from "../src/alignfinder-evidence";
const sample = { concept_only:true, strategic:false, source:"Synthetic", projection:"Approximate local equirectangular, not engineering CRS", alignment:[[-1.4,53.2,100],[-1.41,53.21,105]],length_m:1200,grade_feasible:true,issues:[] };
it("retains concept route data and rejects invalid or non-concept coordinates", () => {
  expect(readAlignFinderEvidence(JSON.stringify(sample))).toEqual(sample);
  expect(() => readAlignFinderEvidence(JSON.stringify({...sample,concept_only:false}))).toThrow();
  expect(() => readAlignFinderEvidence(JSON.stringify({...sample,alignment:[[425000,370000,100],[-1.41,53.21,105]]}))).toThrow();
});

it("reads partial estimates without assigning missing costs or carbon", () => {
  const data = {concept:true,source:"Synthetic",mode:"demo",catalogue:{},options:[{name:"A",estimate:{status:"partial",cost:1200}},{name:"B",estimate:null}]};
  expect(readAlignFinderEstimate(JSON.stringify(data))).toEqual(data);
});
