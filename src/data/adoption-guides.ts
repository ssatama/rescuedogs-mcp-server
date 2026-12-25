// Import rules checked against the linked official sources in December 2026.
// The longer version is the European Rescue Guide on rescuedogs.me.
const FULL_GUIDE = "https://www.rescuedogs.me/guides/european-rescue-guide";

export const ADOPTION_GUIDES: Record<string, string> = {
  overview: `# How Rescue Dog Adoption Works

1. **Find a dog.** Every listing links to the rescue's own adoption page, where you apply. rescuedogs.me takes no applications or payments.
2. **Apply.** Most rescues answer within a few days and check references and, for tenants, the landlord's permission.
3. **Home check.** In person or by video.
4. **Meet the dog.** In person if the dog is in your country. From abroad this is usually a video call.
5. **Preparation and transport.** The rescue vaccinates, tests and microchips the dog, handles the import paperwork and books transport.
6. **Arrival.** Expect 6-10 weeks from application to arrival for a dog from abroad, less for one already in your country.

Before you commit to a dog from abroad, ask for its Mediterranean disease test results and full medical records.

*Topics: transport (import rules), fees, requirements, timeline. Add country (GB, IE, DE, FR or CH) for national rules.*
*Full guide: ${FULL_GUIDE}*`,

  transport: `# Dog Transport and Import Rules

## An adoption is a commercial import, not pet travel

When you adopt, the dog changes owner and travels without you. That makes the journey a commercial movement, with stricter rules than taking your own dog on holiday. The papers for travelling with your own pet are not enough. The rescue normally handles the transport paperwork, so ask how it does. Some countries also put duties on you, such as registering the dog.

## Moving to another EU country

[EU rules](https://food.ec.europa.eu/animals/live-animal-movements/dogs-cats-and-ferrets/movements-within-eu_en) require:
- a microchip, fitted before the rabies vaccination
- rabies vaccination from 12 weeks of age, at least 21 days before travel
- the dog's passport and an individual health certificate from an official veterinarian
- a registered establishment of origin, which must be approved if it is a shelter or assembly centre
- notice to the destination through TRACES
- tapeworm treatment by a vet 24-120 hours before arriving in Ireland, Finland, Malta, Northern Ireland or Norway

## Entering the EU from outside it

Norway, Switzerland and Northern Ireland follow the rules above. Dogs from Great Britain, Bosnia, North Macedonia, Turkey and most other countries outside the EU fall under [stricter entry rules](https://food.ec.europa.eu/animals/live-animal-movements/dogs-cats-and-ferrets/entry-union_en):
- the country must be authorised for dog imports, and the establishment of origin registered or approved
- a microchip, then a rabies vaccination at least 21 days before travel
- an animal health certificate from the country of origin. An EU pet passport does not replace it
- checks at a border control post on arrival, announced at least one working day ahead
- tapeworm treatment, for the same destinations as above
- from countries not on the EU's [list of those exempt](https://food.ec.europa.eu/animals/live-animal-movements/dogs-cats-and-ferrets/listing-territories-and-non-eu-countries_en), such as Turkey, a rabies antibody blood test at least 30 days after vaccination, then a three-month wait

Great Britain has its own rules, and Switzerland adds steps to the EU ones. Ask for this topic with country GB or CH.

## The journey

- Most dogs travel by van with individual compartments, 3-5 days from Romania or Spain to the UK, with regular stops
- Flying is faster but dearer, and airlines restrict flat-faced breeds

*Rules change. The rescue and your veterinary authority have the final word.*
*Full guide: ${FULL_GUIDE}*`,

  fees: `# Adoption Fees Explained

Most rescues that bring dogs from abroad charge about **£400-610 (€470-715)**, often with transport included. Ask whether it is.

*Use rescuedogs_list_organizations for each rescue's usual fee and currency, and the dog's adoption page for the fee that applies.*

## Usually included
- Vaccinations, microchip and passport
- Neutering, if the dog is old enough
- Worming and flea treatment
- For dogs from the south, tests for heartworm, tick-borne diseases and leishmaniasis
- Import paperwork

## Ask about
- Transport, if it is charged separately
- Which disease tests were done, and the results
- What happens to the fee if the adoption doesn't work out

## The first year
Budget another £1,500-2,000 (€1,755-2,340) for food, insurance, equipment and vet care. A dog with leishmaniasis can cost far more over its life.

*Full guide: ${FULL_GUIDE}*`,

  requirements: `# Adoption Requirements

Each rescue sets its own. Most ask for:

## Home
- A home check, in person or by video
- Secure fencing, if you have a garden. Not every rescue requires a garden
- Written permission from the landlord, if you rent

## Household
- Everyone in the household agrees
- Children and pets the dog can live with. Check the dog's profile, and ask the rescue where it says nothing
- A plan for the hours you are out

## You
- ID and proof of address
- Dog experience, for some dogs
- A signed adoption contract. Many require the dog to come back to the rescue if you can't keep it

*The dog's adoption page has the requirements that apply.*`,

  timeline: `# Typical Adoption Timeline

**6-10 weeks** from application to arrival for a dog from abroad:

- **Weeks 1-3: application and home check.** The application takes 1-7 days to review. The home check follows 1-2 weeks after approval.
- **Weeks 3-6: preparing the dog.** Vaccinations, disease tests and neutering. After a first rabies vaccination the dog must wait 21 days before it can travel.
- **Weeks 7-10: transport.** A place on a shared van usually takes 2-4 weeks to come up.

**Faster:** 3-4 weeks if the dog is vaccinated and transport is ready, and less for a dog already in your country.

**Slower:** beyond 12 weeks if the van has to fill up, references are late, or the dog needs treatment. A dog that needs a rabies blood test, for example from Turkey, waits about three months more.

A puppy from abroad can't arrive before about 15 weeks of age.

*Full guide: ${FULL_GUIDE}*`,
};

const EU_RULES =
  "Every dog needs a microchip, then a rabies vaccination at least 21 days before travel. From another EU country it also needs a passport and a TRACES health certificate. From outside the EU, which includes Great Britain but not Northern Ireland, Norway or Switzerland, an animal health certificate takes the place of those two, the dog enters through a border control post, and from some countries it needs a rabies blood test as well. The transport topic has both sets of rules.";

export const COUNTRY_SPECIFIC_GUIDES: Record<string, string> = {
  GB: `

## UK-Specific Information (Great Britain)

Adopting from abroad falls under the [commercial import rules](https://www.gov.uk/guidance/import-live-animals-and-germinal-products-to-great-britain-under-balai-rules), rescue animals included. The pet travel scheme does not apply.

- The rescue needs a health certificate for the dog, registered premises of origin, and must notify APHA through IPAFFS before arrival
- Microchip, then rabies vaccination from 12 weeks of age, then 21 days before travel
- Tapeworm treatment 24-120 hours before arrival, whichever country the dog comes from. The exemptions for pet travel do not apply
- From Romania, Ukraine, Belarus or Poland the importer must have Approved Importer status
- From Romania the dog must test negative for [Brucella canis](https://www.gov.uk/guidance/brucella-canis-testing-dogs-before-import) before import
- Dogs may only come from [approved countries](https://www.gov.uk/government/publications/dogs-cats-or-ferrets-live-or-germinal-products-import-information-notes/commercial-import-of-dogs-cats-and-ferrets-import-information-note-iin-bllv5b). Some of those outside the EU also require a rabies blood test and a three-month wait. From any other country a dog can't be imported commercially at all
- Not yet in force as of December 2026: a [2025 Act](https://www.legislation.gov.uk/ukpga/2025/30) that will ban bringing in dogs under six months old

Many UK rescues also list dogs that are already in the country, which need none of this, and neither do dogs coming from Northern Ireland. Bringing a dog into Northern Ireland follows the EU rules.`,
  IE: `

## Ireland-Specific Information

EU [commercial movement rules](https://www.gov.ie/en/publication/ffadc-commercial-dog-cat-or-ferret-movements) apply. ${EU_RULES}

- Tapeworm treatment by a vet 24-120 hours before arrival, recorded in the passport and certificate (not from Finland, Norway, Malta or Northern Ireland)`,
  DE: `

## Germany-Specific Information

EU commercial movement rules apply. ${EU_RULES}

- An organization that brings dogs into Germany to rehome them for a fee needs a permit under [§ 11 Tierschutzgesetz](https://www.gesetze-im-internet.de/tierschg/__11.html). Ask to see it
- [Importing is banned](https://zoll.de/EN/Private-individuals/Travel/Entering-Germany/Restrictions/Dangerous-dogs/dangerous-dogs.html) for Pit Bull Terriers, American Staffordshire Terriers, Staffordshire Bull Terriers, Bull Terriers and their crosses. Other breeds may not be imported either if the state where the dog will live presumes them dangerous, so check your state's list
- Most municipalities charge a dog tax (Hundesteuer)`,
  FR: `

## France-Specific Information

EU commercial movement rules apply. ${EU_RULES}

- [Category 1 dogs may not enter France](https://www.service-public.gouv.fr/particuliers/vosdroits/F35788), not even in transit: dogs without pedigree papers that resemble American Staffordshire Terriers, Mastiffs or Tosas. That can include rescue crosses, so ask before applying
- Category 2 dogs, such as Rottweilers, may enter under conditions on the owner`,
  CH: `

## Switzerland-Specific Information

Switzerland is outside the EU. A dog brought in by someone else for you is a [commercial import](https://www.bazg.admin.ch/de/mit-hund-und-katze-in-die-schweiz), not pet travel.

- From the EU, the [same animal health rules](https://www.blv.admin.ch/en/import-animals-and-animal-products-eu) apply as between EU countries: microchip, rabies vaccination at least 21 days before travel, passport and a TRACES health certificate
- Everyone involved in the import, private people included, must be [registered in TRACES](https://www.blv.admin.ch/de/traces-de) beforehand, in Switzerland through the canton. Ask the rescue who does this
- From outside the EU, ask the Federal Food Safety and Veterinary Office (BLV) for the rules before you commit to a dog
- The dog must be declared at customs. Expect 8.1% import VAT on the adoption fee, vet costs and transport together, and possibly other charges. Don't count on the CHF 150 allowance for travellers. Ask the rescue who declares and pays, and confirm with customs (BAZG)
- Before the dog arrives, register as a dog owner with your commune. You may not import a dog until you have
- Then have a Swiss vet [register the dog in AMICUS](https://www.blv.admin.ch/blv/de/home/tiere/transport-und-handel/tierverkehrskontrolle/registrierung.html) within ten days of arrival
- Dogs with cropped ears or docked tails may not be imported`,
};
