// SPDX-License-Identifier: Apache-2.0
import type { ExistingNetwork } from '@permitzip/bim-pack-civil/ui'
import { millLaneChanges, millLaneDrainage } from './mill-lane-drainage'

// IFC Tag → GlobalId from the R08 Existing and Proposed SW01 reference fragments.
// The 53 retained tags share GlobalIds. The 33 changed tags have their own IDs.
const byTag = new Map([
  ['SW-M-GL01', '21bduA3NXKYOxF9mrArZv3'],
  ['SW-M-GL01A', '3k80D7afbVl8$xsYA4GbX_'],
  ['SW-M-GL02', '0L0IqeljPSTx73H89hVHfC'],
  ['SW-M-GL02A', '0za78lYOrVCOk2imuqWcfo'],
  ['SW-M-GL03', '0_q3lCQbrQee4dpccBtACR'],
  ['SW-M-GL03A', '0ILzk53nXT8wKoXUBjfP_J'],
  ['SW-M-GL04', '1O7MEfncXP2AjE2jOPMxSd'],
  ['SW-M-GL04A', '3juDE6$G1Ojv5ojAQ6OpEO'],
  ['SW-M-GL05', '0oopMnvGrUKPl9oF9W77VW'],
  ['SW-M-GL06', '1iajUwSF9MGOdOSdWKg5la'],
  ['SW-M-GY01', '1xLjRass9UWxPktHFuJ4Ts'],
  ['SW-M-GY01A', '0lmurjv2TPafLDOKyccSU2'],
  ['SW-M-GY02', '3xKow9xZLSKBi2qC0YaTpZ'],
  ['SW-M-GY02A', '1syb1lotXPYBWa5_SKuw_h'],
  ['SW-M-GY03', '0R8DCvKhnTMxlXzd7x_sTe'],
  ['SW-M-GY03A', '0mXmEnnsrVYw1Y91qI_SwO'],
  ['SW-M-GY04', '1mvdv5lSjQkwlJZgvuUEzC'],
  ['SW-M-GY04A', '0j_A_i9BDGnQoZl3KKBt7m'],
  ['SW-M-GY05', '0rZi_JTGzGPBbsAjRrQvTR'],
  ['SW-M-GY06', '0zi$PiIv1OMw6DJQqx6WFc'],
  ['SW-M-MH01', '0Wnkn66R1SMv8mPW24yp$c'],
  ['SW-M-MH02', '1Jc_o0PR1PePbXmkhhZbzp'],
  ['SW-M-MH03', '315oDJfNnMvfJCoE0HPhuI'],
  ['SW-M-MH04', '3UXLmBWd5JVxOCFngzvJnw'],
  ['SW-M-P01', '3xmi6Nb8fIUgyYhF_cF3sa'],
  ['SW-M-P02', '30TDkznKXQ0u4$Ms1WJoZj'],
  ['SW-M-P03', '3Dkt$kePnPYgyLqm_xNu44'],
  ['SW-M-P04', '3MUMuY4HPI8ezxhWzpryVa'],
  ['SW-N-GL01', '0BCcgWR0fN586nl09QYt8K'],
  ['SW-N-GL02', '1MDYR78bHJq8Qi_1sOeMm2'],
  ['SW-N-GL03', '2JjKX66kXUOBUpTJWpCA2K'],
  ['SW-N-GL03A', '3fWqiuirjPfOU7TRFlYhMJ'],
  ['SW-N-GL04', '2m$6nD$RvS0fe3J2SniBkW'],
  ['SW-N-GL04A', '0YWyl9ymHUwOHtGe70nN8d'],
  ['SW-N-GL05', '2vAbo2ZmTMO9OPh8qYn8Xp'],
  ['SW-N-GL05A', '2suAum0_1OU8TRR_BMODEI'],
  ['SW-N-GL06', '3XtQADYTrQRvcGGrsM7FJK'],
  ['SW-N-GL06A', '1B3SNs0c1P1gQWcDPROM00'],
  ['SW-N-GL07', '0o4XLkfWTRv9CwebQDzNel'],
  ['SW-N-GL08', '3TA1WCMQ9G39n_ZY0lEjlE'],
  ['SW-N-GY01', '3nSro3qCrQhgu01xjQ_Bet'],
  ['SW-N-GY02', '20ton5tXPVERAZTSNxFHvh'],
  ['SW-N-GY03', '1arD5anPDIo8Fh6xvO7caL'],
  ['SW-N-GY03A', '09B8RdrNbKORaX0RSx6KrT'],
  ['SW-N-GY04', '1GP8l8XyfOyekJd$ssqeo0'],
  ['SW-N-GY04A', '0oK_M8MH1NPA5GcJG5AuvF'],
  ['SW-N-GY05', '10BYlPOqTNHuXoWmrbwdKy'],
  ['SW-N-GY05A', '2_FmEDGJvKKxL6nwLsqXcO'],
  ['SW-N-GY06', '12Lv28_Z5SKfxiCkLKFGth'],
  ['SW-N-GY06A', '1TGhZ6QZXR3OgLZUHtnObj'],
  ['SW-N-GY07', '1Rj6D6rM9TYAkz02Hm0vmA'],
  ['SW-N-GY08', '3n61oq3kHS6u_oOCttnE$G'],
  ['SW-N-MH01', '2vaiEW_rDUKhkpb7ozSTVZ'],
  ['SW-N-MH02', '1T5mPZ6pXImxTntygy0B28'],
  ['SW-N-MH03', '1OLqy0$NDGYA9eyP718pIp'],
  ['SW-N-MH04', '1un9kDBOHUZfDtAE0bwILT'],
  ['SW-N-MH05', '0unVtu2zHIH9SRsJaHfX7W'],
  ['SW-N-MH06', '2SKm91TyDUIwIke4w8r3u2'],
  ['SW-N-MH07', '3ECDClPbvLmgX$xPXgqLzz'],
  ['SW-N-MH08', '2T361gSJ5L3wOEsN9rqMja'],
  ['SW-N-P01', '2wf87e7irOJhRrTEIbK0WN'],
  ['SW-N-P02', '3Zm_J84wLLthDQQJlujnvL'],
  ['SW-N-P03', '04mgS9eIDNyOdo6IiakBoH'],
  ['SW-N-P04', '1vQtXnwfvHCfbm3ZfcT6eh'],
  ['SW-N-P05', '2RQA5_ei1J3ersrjQ2BYKu'],
  ['SW-N-P06', '0NV6Q4_1rJ9euvowCvOELG'],
  ['SW-N-P07', '2nE7juy0LULgyv$zbtEH3L'],
  ['SW-R-GL01', '3i8s_PX7LVpAxC3MJVtX7_'],
  ['SW-R-GL01A', '3t$wQehRrS_O0X5YH$QLWz'],
  ['SW-R-GL02', '1Ke03LC2fNqgEk7e04M8cE'],
  ['SW-R-GL02A', '0VJaZs9MzS9PU0avA68bnk'],
  ['SW-R-GY01', '0TLkGtHc5JbPMfREOq5EAq'],
  ['SW-R-GY01A', '1EwUuqYHPHJwEs26_otEXX'],
  ['SW-R-GY02', '05Jv2YCHPL0hhj30s6YIc2'],
  ['SW-R-GY02A', '1J6mbk8SbILORVDJ$7wO9d'],
  ['SW-S-GL01', '284LhjAHPLeAQce$8pVZoc'],
  ['SW-S-GL02', '2CHeycxsbLNu7CYSUzIA5N'],
  ['SW-S-GL03', '2djE4QNwnIsgpRFB_FfcFV'],
  ['SW-S-GL03A', '0WKpUwmfrGde7lsIu0M8Xh'],
  ['SW-S-GL04', '20ImRhHLzNWxE5ASGQKe6K'],
  ['SW-S-GL04A', '39WJ7s7SLKoPxUtRehfv8v'],
  ['SW-S-GL05', '1CxHywjyHHlftNpHVGvj9y'],
  ['SW-S-GL05A', '1zhknqd7PQlgZgA$SaR5S8'],
  ['SW-S-GL06', '3FjxKC1$LJEeEHqJhAEAGy'],
  ['SW-S-GL06A', '1J6d$xGxPRhOi05Kmof5To'],
  ['SW-S-GL07', '3$05z6ntjVsA32G3h6yOsu'],
  ['SW-S-GL08', '1_BjJbjmzP6B2vFZrS2HT3'],
  ['SW-S-GY01', '1jvvBi_D1Qg9_DIMDbZ6zT'],
  ['SW-S-GY02', '20KLWTDlTU7hv1TGa4u3eX'],
  ['SW-S-GY03', '3GNUEPAdzGhPeD$cyx9P3t'],
  ['SW-S-GY03A', '3NaxuOxjbJafCZa8qD2xNT'],
  ['SW-S-GY04', '0kaRBysZ9UO8L$JgxUlVWs'],
  ['SW-S-GY04A', '3SNEXGonDU$fvwtRCuG0Ep'],
  ['SW-S-GY05', '1tOxO88rzTyuOvdBk4Zyec'],
  ['SW-S-GY05A', '0a12b9hPfNTeb3OCeHddV1'],
  ['SW-S-GY06', '16yUHWQ39R3QzdAqozfTt1'],
  ['SW-S-GY06A', '2Sso_C9BfVsv0wmIrHOlcb'],
  ['SW-S-GY07', '1K4GEpTYjLgvaZSMVedLSi'],
  ['SW-S-GY08', '1i7_FbD65LquSRVHZoonGl'],
  ['SW-S-MH01', '2F6mwpOBLRjfNURJZF38H9'],
  ['SW-S-MH02', '0_NDp3BhHIQuty9X2hyOAb'],
  ['SW-S-MH03', '3dmBXTG3TQRwzUSH4iIA4S'],
  ['SW-S-MH04', '3VmBCBNdrRJxe0f3hSATBY'],
  ['SW-S-MH04A', '3xSIKOoXvTcQP5Y1E1jBru'],
  ['SW-S-MH05', '0A44Mn9wrOBxLMd9vwfF9Z'],
  ['SW-S-MH05A', '1365EtT$LRSu2buFQ0JE6e'],
  ['SW-S-MH06', '1OjyqAgdbHwg0TO$fvYNp8'],
  ['SW-S-MH07', '2VapzwIk9Gq8LH8BbILlJU'],
  ['SW-S-MH08', '2euvUNDPLKcfW4JwdwTtGz'],
  ['SW-S-P01', '17mK9DkozKXxYW7JynHRWA'],
  ['SW-S-P02', '0pRZyziH9KKAL86PtD7sCr'],
  ['SW-S-P03', '2U7oIcbSXSkR$YstrTpX$K'],
  ['SW-S-P03A', '0kiX88GdbN49kThq6A5cR6'],
  ['SW-S-P04', '2fE0Flgx1Pbeix5nt6Bsgq'],
  ['SW-S-P04A', '28pRKL4ErTTvU2q83XHVO7'],
  ['SW-S-P05', '0iCdJmmXzLvQEevK4Qfus9'],
  ['SW-S-P05A', '0uselXdhLNy911cPi$vYcW'],
  ['SW-S-P06', '3h6lmNhwHLBBlVIIAl_71p'],
  ['SW-S-P07', '3Zj_G0KdjJhwUDD$EEg1dk'],
])

const nodes = new Map(millLaneDrainage.nodes.map(n => [n.id, n]))
const pipes = new Map(millLaneDrainage.pipes.map(p => [p.id, p]))

// An imported or native survey can reuse tags. Require the complete surveyed
// geometry and connectivity, allowing condition and hydraulic inputs to change.
function matches(survey: ExistingNetwork) {
  if (survey.nativeSystemId || survey.source !== millLaneDrainage.source ||
      survey.crs !== millLaneDrainage.crs || survey.verticalDatum !== millLaneDrainage.verticalDatum ||
      survey.nodes.length !== nodes.size || survey.pipes.length !== pipes.size) return false
  const seen = new Set<string>()
  for (const n of survey.nodes) {
    const base = nodes.get(n.id)
    if (!base || seen.has(n.id) || n.kind !== base.kind || n.x !== base.x || n.y !== base.y ||
        n.rim !== base.rim || n.invert !== base.invert || n.diameter !== base.diameter) return false
    seen.add(n.id)
  }
  for (const p of survey.pipes) {
    const base = pipes.get(p.id)
    if (!base || seen.has(p.id) || p.from !== base.from || p.to !== base.to || p.us !== base.us ||
        p.ds !== base.ds || p.diameter !== base.diameter || p.outer !== base.outer) return false
    seen.add(p.id)
  }
  return true
}

export function millLaneDrainageLink(modelId: string, survey: ExistingNetwork, ids: readonly string[]):
  { referenceId: string, globalIds: string[], inferred: number } | undefined {
  // Studies uses the Proposed base link. Never target the optional studies overlay.
  const referenceId = modelId === 'mill-lane-studies' ? 'mill-lane-proposed' : modelId
  if ((referenceId !== 'mill-lane-existing' && referenceId !== 'mill-lane-proposed') || !matches(survey)) return
  const globalIds: string[] = []
  let inferred = 0
  for (const id of new Set(ids)) {
    if (!nodes.has(id) && !pipes.has(id)) return
    // An A-suffix match identifies an inferred comparison counterpart only.
    // Removal decisions and original positions come from the Existing survey.
    const tag = referenceId === 'mill-lane-existing' ? id : millLaneChanges[id]
    const guid = tag && byTag.get(tag)
    if (!guid) return
    if (tag !== id) inferred++
    globalIds.push(guid)
  }
  return { referenceId, globalIds, inferred }
}
