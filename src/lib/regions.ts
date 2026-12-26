import type { CourtLevel, OutcomeType, RegionId } from '../types'

export interface RegionInfo {
  id: RegionId
  label: string // shown in the switcher
  short: string
  country: string
  eyebrow: string // hero eyebrow
  scope: string[] // About page bullets
  scopeNote: string
  levelLabels: Record<CourtLevel, string>
  progression: { title: string; body: string }[]
  progressionNote: string
  outcomes: OutcomeType[] // the outcome types that are meaningful in this region
  outcomeHeading: string
  outcomeBlurb: string
  searchHint: string
  featuredCaseId: string
}

export const REGIONS: Record<RegionId, RegionInfo> = {
  'IN-MH': {
    id: 'IN-MH',
    label: 'India: Maharashtra',
    short: 'Maharashtra',
    country: 'India',
    eyebrow: 'Maharashtra · Bombay High Court to the Supreme Court',
    scope: [
      'District and Sessions Courts in Maharashtra',
      'Bombay High Court, including the Nagpur and Aurangabad Benches',
      'Supreme Court of India, in cases originating in Maharashtra',
      'Matters that start directly in the High Court',
    ],
    scopeNote: 'Priority is Bombay High Court and Supreme Court judgments.',
    levelLabels: { district: 'District / trial court', high: 'High Court', supreme: 'Supreme Court' },
    progression: [
      { title: 'District and Sessions Courts', body: 'Trial, or first appeal from Magistrates. Includes Special Courts such as MCOCA and POCSO courts.' },
      { title: 'Appellate court, where applicable', body: 'Appeals from a Magistrate to Sessions, or civil first appeals. Skipped where the High Court hears the first appeal.' },
      { title: 'Bombay High Court', body: 'Principal Seat, Nagpur Bench, Aurangabad Bench. Appeals, confirmation of sentences and writs under Article 226.' },
      { title: 'Supreme Court of India', body: 'Special leave petitions and appeals. Original writ jurisdiction under Article 32.' },
    ],
    progressionNote: 'A matter can also begin in the High Court (writ petitions, original side), as with the Vodafone tax dispute.',
    outcomes: ['slp-dismissed-no-reasons', 'slp-dismissed-with-reasons', 'leave-granted-appeal-decided', 'appeal-allowed', 'appeal-dismissed', 'modified-or-remanded'],
    outcomeHeading: 'A Supreme Court order is not one thing',
    outcomeBlurb: 'NyayaLens never treats the dismissal of a special leave petition as approval of every finding in the High Court judgment. Each Supreme Court event is tagged with one of these outcomes.',
    searchHint: 'e.g. skin-to-skin, cheque dishonour, Article 19(1)(g)',
    featuredCaseId: 'attorney-general-v-satish',
  },
  'US-CA': {
    id: 'US-CA',
    label: 'USA: California',
    short: 'California',
    country: 'United States',
    eyebrow: 'California · state and federal courts to the U.S. Supreme Court',
    scope: [
      'California Superior Courts (trial) and the Courts of Appeal',
      'Supreme Court of California',
      'Federal courts sitting in California and the Ninth Circuit, and the Federal Circuit where it applies',
      'U.S. Supreme Court decisions in cases that began in California',
    ],
    scopeNote: 'California has two court systems, state and federal. A case can move within one system and, on a federal question, from the state system to the U.S. Supreme Court.',
    levelLabels: { district: 'Trial courts', high: 'Appellate courts', supreme: 'U.S. Supreme Court' },
    progression: [
      { title: 'Trial courts', body: 'California Superior Courts, or the federal district courts in California (Northern, Eastern, Central, Southern) and special three-judge courts.' },
      { title: 'Intermediate appeals', body: 'California Courts of Appeal for state cases; the Ninth Circuit (and the Federal Circuit for patent and some copyright appeals) for federal cases.' },
      { title: 'California Supreme Court', body: 'Final word on California law, including the California Constitution. Also answers questions certified by federal courts.' },
      { title: 'U.S. Supreme Court', body: 'Certiorari from state high courts and federal circuits on federal questions, and direct appeal from three-judge courts.' },
    ],
    progressionNote: 'A state-law ruling that rests on an adequate state ground is not reviewed by the U.S. Supreme Court, as with People v. Anderson.',
    outcomes: ['cert-denied', 'cert-granted-decided', 'affirmed', 'reversed-or-vacated', 'modified-or-remanded'],
    outcomeHeading: 'A denial of certiorari is not a ruling on the merits',
    outcomeBlurb: 'NyayaLens records a denial of certiorari as its own outcome and never treats it as approval of the lower court\'s reasoning.',
    searchHint: 'e.g. Fourth Amendment, fair use, ABC test, Proposition 8',
    featuredCaseId: 'hollingsworth-v-perry-proposition-8',
  },
}

export const DEFAULT_REGION: RegionId = 'IN-MH'
export const REGION_IDS = Object.keys(REGIONS) as RegionId[]
