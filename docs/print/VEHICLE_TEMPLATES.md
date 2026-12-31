# Vehicle templates — where model-specific outlines come from

Tela's wrap designer offers four kinds of vehicle template, and it always says which one you are looking at:

| Badge | What it is | Where the numbers come from |
|---|---|---|
| **Verified dims** | A real make/model/config (e.g. Ford Transit 148″ EL high roof) | Overall length, height, width, wheelbase and overhangs copied from the **manufacturer's own published spec sheet**, cross-checked (front overhang + wheelbase + rear overhang = overall length). The *outline* is still drawn by us from those numbers, so it is labelled "estimated outline". |
| **Estimated** | A real make/model/config whose numbers only came from dealer or aggregator pages, or a parametric shape (the original 8 generic templates) | Third-party listings (cited per vehicle) or ratios of what you measure. |
| **Shop-measured** | A template an installer measured on a real vehicle and saved to the shared library | The installer. Owner-written, readable by everyone, never edited by anyone else. |
| **Photo-traced** | An outline traced from a straight-on side photo, scaled by one known length | Your photo + your tape measure. Accuracy depends on the photo (lens distortion, angle). |

Every template keeps the **"measure before print"** warning. No template here is an OEM body drawing.

## How wrap shops get model-specific templates today

* **Commercial vector libraries.** Shops subscribe to libraries of to-scale vector outlines (side, front, rear, top) per make/model/year:
  * **Pro Vehicle Outlines (PVO)**, now sold by EFI Fiery as an online subscription (launched October 2022) with 19,500+ templates from 1993 on, an admin console for seats, and a companion quoting tool (PVO WrapUP). Previously sold on a printed book plus flash drive. Sources: [Fiery press release (PDF)](https://www.fiery.com/wp-content/uploads/sites/3/documents/3206/efi_fiery_pvo_release_final_en_us.pdf), [Big Picture](https://bigpicturemag.com/efi-fiery-launches-subscription-program-for-pro-vehicle-outlines/amp/), [The Cannata Report](https://thecannatareport.com/breaking-news/efi-fierys-pro-vehicles-online-subscription-program-provides-vehicle-templates), [Wide Format Image](https://wideformatimage.com.au/?p=28097).
  * **SAi Sign Design Elements**, a stock library bundled with SAi (Flexi) subscriptions with ~23,000 car and truck templates. Source: [printing.org](https://www.printing.org/content/2019/02/22/sai-increases-value-proposition-to-customers-with-launch-of-sign-design-elements).
  * **Art Station** and other vendors sell vector or layered-raster template packs; some are 1:10 layered TIFFs, not vectors. Source: [Graphics Pro — Vehicle Templates 101](https://graphics-pro.com/feature/vehicle-templates-101/).
* **Photo templates for selling, vectors for production.** Shops commonly sell the job on a photo-based mockup, then sign off and produce from a vector template, and they still measure the vehicle. Source: [Graphics Pro](https://graphics-pro.com/feature/vehicle-templates-101/), [Digital Output — A Pattern for Production](https://digitaloutput.net/a-pattern-for-production).
* **Measuring the vehicle.** Every source above assumes the installer measures panels before print: templates go out of date, and trims, roof racks and upfits change the body.

## Licensing and API options

| Option | What it would give us | Status |
|---|---|---|
| Copy or scrape a commercial library (PVO, SAi, Art Station…) | Their outlines | **Not allowed.** These are copyrighted, licensed per seat, and we never reproduce them. |
| License a library for redistribution inside Plajah | Accurate outlines for ~20k vehicles | Possible only by a written deal with the vendor (EFI Fiery for PVO). We found **no public API or redistribution terms**. PVO's published model is per-user subscription seats. Next step: ask EFI Fiery sales about an OEM/integration license. |
| Customer brings their own licensed file | Accurate outline for that job | Works today: import the vendor's EPS/SVG/PDF into Tela and use it as the guide. The customer's license covers their use. We never store it in the shared library. |
| **Our own data** (this module) | Real overall dimensions per config, outlines derived from them | Done for the most-wrapped vans plus the F-150. Facts like "overall length 263.9 in" are not copyrightable; we cite each one. |
| **Photo-to-template** | A traced, scaled side outline of *your* vehicle | Done (`services/print/vehiclePhoto.ts`). |
| **Shop-measured library** | Real measurements that grow the library | Done (`vehicleWrapTemplates` Firestore collection). |

## Seeded data and its sources (accessed 2026-10-22)

**Verified (manufacturer spec sheets)**

* Ford Transit cargo van, MY2025: 130″ regular low roof, 148″ long low / medium / high roof, 148″ extended high roof. Wheelbase, overall length, height, width excluding mirrors, front and rear overhang. [2025 Ford Transit Technical Specifications (Ford media, PDF)](https://www.fromtheroad.ford.com/content/dam/fordmediasite/us/en/library/2025/specs/2025%20Ford%20Transit%20Technical%20Specifications.pdf). Overhangs + wheelbase sum to overall length for every config.
* Ford F-150 SuperCrew, MY2026: 5.5 ft box (145.4″) and 6.5 ft box (157.2″), 4×2 and 4×4 cab heights, front bumper to back of cab. [2026 Ford F-150 Technical Specifications (Ford media, PDF)](https://www.fromtheroad.ford.com/content/dam/fordmediasite/us/en/library/2026/specs/2026_Ford_F150_Specs.pdf).

**Estimated (third-party listings; manufacturer pages blocked automated access or gave no exterior table)**

* Ram ProMaster MY2025 (118 low, 136 low, 159 high, 159 EXT high): [Thibault Chrysler dimension guide](https://blog.thibaultchrysler.com/en/ram-promaster-dimensions-and-specs/). The 159 EXT high-roof figures are listed for the 3500 window van. Configurations: [Stellantis 2025 ProMaster fact sheet](https://media.stellantisnorthamerica.com/newsrelease.do?id=26187).
* Mercedes-Benz Sprinter cargo (144 standard, 144 high, 170 high, 170 EXT high): [Mercedes-Benz of Warwick dimensions page](https://www.mercedesbenzofwarwick.com/2024-mercedes-benz-sprinter-dimensions/). Only width *with* mirrors is published there, so body width is an estimate.
* Chevrolet Express cargo MY2025 (135″ and 155″): [iSeeCars 2025 Express dimensions](https://www.iseecars.com/car/2025-chevrolet-express-dimensions).

Promote any of these to **verified** when someone reads the manufacturer's own spec sheet: set `verified: true`, change the source to the OEM URL, and update the test that pins it.

## What is estimated even on a "verified" template

* The **side outline shape**: nose length, hood height, windshield rake, roof corner radii, rocker height and wheel-arch size come from typical body proportions, not OEM drawings.
* **Zones** (glass, door gaps, handles, fuel door). Wheel arches sit on the published wheelbase and front overhang when those are published.
* The **front, rear, hood and roof** surfaces reuse the generic parametric shapes, sized by the published width and height.
