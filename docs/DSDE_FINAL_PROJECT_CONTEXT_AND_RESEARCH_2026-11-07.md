# DSDE Final Project 2026 — Discussion Context, Research & Candidate Register

> **Old background (7 Nov 2026), kept as a record.** Its "current status" and "next action" lines are out of date. For today's
> state read `docs/PROPOSAL.md` (A11 and A12, still CANDIDATE) and `docs/findings/README.md`.

> Last updated: 2026-11-07 (Asia/Bangkok)
> Owner: DSDE Final Project group
> Purpose: Preserve **all material decisions, research, concerns, caveats and next steps** from the discussion, so another student/assistant/session can continue accurately.
>
> **CURRENT STATUS: TOPIC CANDIDATE — NOT APPROVED / NOT FINAL.**
> **Leading candidate: Bangkok Vehicle Mix Intelligence** (working name; see Section 7).
> No final research question, model, implementation plan, or title has been approved. Do not misrepresent this as an approved topic.

## สรุปภาษาไทยสำหรับอ่านต่อทันที

**สถานะ:** ตอนนี้ **Bangkok Vehicle Mix Intelligence เป็นเพียงหัวข้อ Candidate อันดับหนึ่ง ยังไม่ใช่หัวข้อที่อนุมัติหรือเริ่ม implement อย่างเป็นทางการ** เป้าหมายคือวิเคราะห์ *สัดส่วนประเภทรถที่มองเห็นในภาพ CCTV* เชื่อมกับประเภทถนน/การใช้ที่ดิน ประเมินความน่าเชื่อถือของภาพและ AI แล้วใช้เสนอจุดที่ควรสำรวจจราจรเพิ่มเติม ไม่ใช่สร้างแผนที่รถติดหรือแผนที่อุบัติเหตุซ้ำกับของ กทม.

**ลำดับความคิดและข้อท้วงติงของผู้ใช้:** เริ่มจาก Traffic DNA / Clustering → ตั้งคำถามว่าทำไมต้องใช้กล้องถ้า Google Maps มี traffic pattern อยู่แล้ว → เปลี่ยนมาสนใจประเภทรถ/มอเตอร์ไซค์/ฝน/ประเภทถนน/ลักษณะพื้นที่ → ผู้ใช้ขอประโยชน์ที่นำไปใช้ได้จริง → พบว่ากรุงเทพฯ มีเซนเซอร์น้ำท่วมถนนและ dashboard อยู่แล้ว จึงไม่น่าเลือก flood detection เป็นหัวข้อหลัก → ผู้ใช้ย้ำว่าโจทย์บังคับเก็บข้อมูลจากเว็บและอาจใช้ข้อมูลย้อนหลังได้ → ชี้แจงว่าข้อมูลเว็บย้อนหลังขยายบริบทได้ แต่ไม่ได้เพิ่มจำนวนวันของภาพ CCTV → ค้นคว้าระบบจริงด้าน traffic, road safety, urban planning, CV จึงได้ candidate ปัจจุบัน

**ข้อค้นพบหลัก:** กทม./สนข. มีระบบ BMA Traffic, TCAD, ชุดข้อมูลปริมาณ/ความเร็ว/ความหนาแน่นจาก CCTV และ dashboard อุบัติเหตุแยกประเภทรถอยู่แล้ว การทำเพียง congestion map, crash hotspots, ตรวจจับรถด้วย YOLO หรือ flood dashboard จึงซ้ำกับงานเดิมมาก รายงาน JICA ยืนยันว่าการนับรถจริงยังสำคัญและมุมกล้อง/กลางคืน/มอเตอร์ไซค์กระทบความแม่นยำ

**ข้อมูลในเครื่อง:** 100 กล้อง / 61,319 ภาพ / 25–31 ส.ค. 2026 / ประมาณทุก 10 นาที / ภาพส่วนใหญ่ 352×288 พิกเซล พบ 504 ไฟล์เป็น PNG แต่ชื่อลงท้าย .jpg (พบตัวอย่างภาพว่าง) และภาพขาดมากเช้าวันที่ 27 ส.ค. ห้ามอ้างเป็น flow รถต่อชั่วโมง, ความเร็ว, อัตราอุบัติเหตุ, หรือแนวโน้มหลายปี

**แหล่งข้อมูลเสริมที่พบ:** OSM Overpass (ถนน), กรมพัฒนาที่ดิน ArcGIS (การใช้ที่ดิน), Open-Meteo (ฝนย้อนหลัง), กทม. CCTV inventory, กระทรวงคมนาคม TRAMS (อุบัติเหตุบนโครงข่ายที่ครอบคลุม) ส่วน iTIC archive ที่ดาวน์โหลดได้ตอนนี้จบที่ปี 2023 จึงไม่ใช่ ground truth เดือน ส.ค. 2026 ตรวจข้อกำหนดโจทย์เกี่ยวกับ 3 เว็บ / 1 เว็บ interactive ใน PDF เดิมด้วย

**ก้าวถัดไป:** ทำ pilot ภาพ 5–10 กล้องและทำ human labels ตรวจคุณภาพการจำแนกรถยนต์/มอเตอร์ไซค์ ตรวจว่าพิกัดเชื่อมถนนที่ *ปรากฏจริงในภาพ* ได้ไหม แล้วค่อยตัดสินใจเลือกหัวข้อ ถ้าโมเดลจำแนกมอเตอร์ไซค์ไม่ได้แม่นยำพอ ให้พิจารณา CCTV AI-Readiness เป็นหัวข้อสำรอง **ยังไม่มีการอนุมัติหัวข้อสุดท้าย**

---

## 1. Assignment and available project files

Source assignment: `2110403_2026s1_Project_CEDT.pdf` (in this folder).

Previously extracted requirements, subject to checking the assignment PDF before submission:
- Course: 2110403 Data Science and Data Engineering (DSDE), CEDT 2026 semester 1.
- Theme/data: Bangkok CCTV Image Analysis.
- Group size: maximum 6 students; registration deadline: 2026-11-15.
- Project submission deadline: 2026-12-06.
- Weight: 15% of course grade (implementation 10%, other components 5% according to prior reading).
- Must include **Data Engineering**, **Data Science**, **BI Dashboard**, and useful conclusions/insights.
- Mandatory extra online data collection: either **3 distinct web/API sources** using simple scraping/data acquisition, OR **1 interactive site** requiring browser automation (Selenium/Playwright/Crawlee); confirm the exact distinction in the PDF. **Simple scraping alone is not sufficient Data Engineering**: make a substantive cleaning/integration/ETL pipeline.
- Expected hand-in mentioned earlier: project code, slides/materials, ~15-minute presentation/video posted to YouTube, Google Drive links, Discord submission channel. Verify deliverable format against PDF.

Files located on user's Windows PC:
- `C:\Users\KaoPat\Desktop\CEDT\DSDE_Final_Project_2026\2110403_2026s1_Project_CEDT.pdf`
- `C:\Users\KaoPat\Desktop\CEDT\DSDE_Final_Project_2026\cctv_info.csv`
- `C:\Users\KaoPat\Desktop\CEDT\DSDE_Final_Project_2026\cctv_images.zip`
- `C:\Users\KaoPat\Desktop\CEDT\DSDE_Final_Project_2026\cctv_images\\` (extracted images)

The user originally requested that all downloaded inputs be organized in the DSDE Final Project folder. This document must coexist with those inputs and does not rename, move, or modify them.

## 2. Previously verified CCTV dataset audit

Findings from the prior local inspection of the user's files, NOT estimates of Bangkok's whole CCTV network:
- `cctv_info.csv`: 100 unique camera IDs, each with coordinates; records indicate 61,319 images. Camera counts span ~604–631 images each.
- Archive: exactly 61,319 image files in 100 camera directories.
- Dates: **2026-08-25 through 2026-08-31** (seven days); typically snapshots from about **06:00–21:01**, ~10-minute spacing, not continuous video.
- A shared morning collection gap on **2026-08-27**: observed file counts by hour 06=18, 07=87, 08=114, versus ~600 per ordinary hour network-wide; that day total 7,438 files versus ~9,000 on more complete days. Do not treat absent images as zero traffic.
- File signatures: 60,815 JPEG-signature files; **504 PNG-signature files with a `.jpg` extension** (across all 100 cameras). One inspected PNG sample was a blank white placeholder; do NOT assert that all 504 are blank without testing.
- A JPEG sample from each of 100 cameras decoded; 99 samples were 352×288 pixels, one camera 395 sample was 348×261 pixels. The tested JPEG files had ~602–604 bytes of HTML trailing their EOI marker, which may cause failures with strict image readers. Confirm impact by decoder before writing any global repair.
- Different fixed viewing angles, distance to road, lane coverage, night glare and brightness across cameras; not all cameras have a consistent, crop-ready road ROI.

**Interpretation constraints**:
- A 10-minute still-frame sample counts **vehicles visible at a moment**, NOT distinct vehicles passing per hour, true traffic volume, speed, headway, trajectories or annual vehicle-kilometers traveled. Occupancy/presence may be estimated with careful labels but must not be called flow.
- Seven days does not represent long-term, monthly, seasonal, or year-over-year trends.
- Cameras are not a random sample of all Bangkok roads; location and field-of-view biases may be severe.
- Low-resolution motorcycles may be hard to distinguish from cars; manual labels and per-camera validation are mandatory before using model output for city conclusions.
- Never assume observed motorcycle share is a crash-risk score or the denominator for a crash **rate**.
- Supplementing with historical web data provides context; it does not extend the underlying CCTV observation period.

## 3. Full idea and discussion history (chronological decision log)

### 3.1 Initial idea: Traffic DNA / Clustering
Concept: extract camera-level daily/hourly vehicle activity profiles, cluster cameras into recurring patterns (commuter road, mixed commercial road, etc.), and map clusters.

User challenged: "Why use CCTV? Google Maps already shows traffic patterns." Valid concern: Google Maps and other traffic platforms already present congestion/typical speed. A generic traffic density/heatmap/clustering deliverable is redundant and cannot credibly claim novelty.

Status: **DE-PRIORITIZED as the primary problem**. Clustering may remain a DS technique if it answers an additional, operationally useful question.

### 3.2 Alternate research questions discussed
The user suggested:
1. Which vehicle type appears most on roads?
2. Which roads show a high proportion of motorcycles?
3. How does observed road condition change when it rains?
4. Are road types associated with observed vehicle composition?

Combined question: "How does vehicle composition differ across Bangkok road types, and is it associated with urban land-use characteristics?"

These are research questions, not established results; tests, baseline comparisons, sampling design, and covariate controls are still needed.

### 3.3 Demand for concrete usefulness
User asked what actionable decisions the outputs enable, rather than only maps/charts:
- Vehicle-mix evidence may help prioritize where to send manual traffic surveyors or install dedicated vehicle counters.
- Combining observed motorcycle presence with road context and documented accidents could prioritize **field audits**. It must NOT independently label "most dangerous roads" or prescribe interventions without traffic exposure and road design validation.
- Rain/road surface observation might help dispatch inspection only if an actual unmet coverage gap can be demonstrated.

### 3.4 Flood monitoring duplication objection
User pointed to BMA's existing road-flood sensor system: https://floodbangkok.bangkok.go.th/road-flood

Research verified BMA has road-water sensors plus a separate situation map integrating cameras and refreshing sensor data ~every 5 minutes. Therefore, "build another flood status map" repeats existing functionality; retrospective image-based rain/wet-road classification had already been researched using Bangkok CCTV.

Status: **NOT RECOMMENDED as standalone project**, unless evidence demonstrates a specific unresolved sensor blind spot and we can evaluate it rigorously.

### 3.5 Mandatory web scraping and seven-day data concern
User noted extra web data collection is required and can bring in more/older information. Correct, but:
- A website having multi-year data does NOT mean there are historical CCTV images for those years.
- For causal/event analyses, rain, incidents, images and location must align in **both geography and timestamp**.
- Different historical years can contextualize comparisons or provide a prior, not enable claims that camera patterns changed over multiple years.
- Three provider websites should contribute meaningful fields to the research, not three arbitrary filler scrapes.

### 3.6 Research Gap Analysis commissioned
Research focused on four tracks:
- Traffic Management
- Road Safety
- Urban Planning
- Computer Vision and data integrity

Finding: many obvious dashboard problems are already solved by public agencies or published research; the gap must be narrow, evidence-backed, and tied to decision-making.

## 4. Research Gap Matrix — as of 2026-11-07

| Track | Existing public system / published work | Realistic potential contribution | Verdict |
|---|---|---|---|
| Traffic management | BMA Traffic, Google's live/typical traffic, Ministry of Transport's TCAD, OTP's published CCTV-derived speed/density/volume | Contextual vehicle-type presence/composition at these sampled cameras, with uncertainty, used to choose follow-up surveys | Generic congestion map = redundant; narrow composition study possible |
| Road safety | BMA Accidents Dashboard (time and vehicle type), BMA historic high-crash spots, Ministry of Public Health RTIDC incident hotspots, MOT accident datasets | **Exposure-data collection gap**: recommend where to survey motorcycle traffic to complement crash statistics | Promising conditional use; cannot derive a risk rate from these snapshots |
| Urban planning | Bangkok GIS, OpenStreetMap roads, Land Development Department land-use polygons | Camera-level visible vehicle mix stratified by road type/land use; test association while accounting for site/camera bias | Strong academic DSDE fit; conclusions are associational |
| Computer vision / image reliability | Existing vehicle-detection studies, BMA CCTV operations/maintenance status, academic CCTV IQA work | "AI-ready data" rather than merely "camera online": quantify missed captures, corrupt/placeholders, blur/glare and detection accuracy | Best technical feasibility; practical for reliability of later analytics |
| Flood | BMA road flood sensors and CCTV situation system | Only a validated blind-spot/false negative study, not a new flood dashboard | Retired as primary topic |

**Important novelty disclaimer:** Seeing no public dashboard for a narrow use does NOT prove the city or a private organization has no such internal system. Never write "no one has built this" without stronger evidence.

## 5. Key research findings and authoritative source links

### 5.1 Existing government systems and datasets

1. **Bangkok Transportation and Traffic Department — official traffic portal/BMA Traffic**: https://traffic.bangkok.go.th/  
   Offers CCTV-related services and real-time traffic information. Do not recreate ordinary live traffic UI as claimed innovation.

2. **Office of Transport and Traffic Policy and Planning (OTP), TCAD recurrent congestion**: https://tcad.otp.go.th/recurrent/congestion  
   Offers congestion-recurrence analysis and filters (date range, hour, day type, road type) with report/data export UI. The existence of this dashboard reduces novelty of generic congestion analysis.

3. **OTP CCTV-derived traffic study open data**: https://data.go.th/dataset/otp_66_05  
   Published fields include camera/location/time, speed, density, traffic volume, capacity, v/c; official metadata states data from **2022-09-05 to 2022-09-11**. The portal's metadata update in 2026 should not be mistaken for new 2026 observations. No verified overlap with the specific 100 assignment cameras.

4. **OTP's 2026 work on CCTV streams for TCAD**: https://www.otp.go.th/post/view/12463  
   An official March 2026 meeting discusses RTSP CCTV-stream integration to analyze congestion. Distinguish research/planning from fully deployed functionality; the existence of the effort is confirmed.

5. **Bangkok Accidents Dashboard**: https://accidents-ttd.bangkok.go.th/dashboard  
   Exposes accident statistics by time and vehicle type, demographics, etc. A simple accident-by-motorcycle chart is NOT a research gap.

6. **BMA Transportation Data page**: https://webportal.bangkok.go.th/public/iepdd/page/sub/29638  
   Includes map links for congested locations, intersections, pedestrian crossings and historical 3-year crash hotspots from ThaiRSC/iTIC.

7. **Ministry of Public Health RTIDC hotspots**: https://rti.moph.go.th/rtidc/public/index.php/map  
   Public cross-source incident/injury/fatality hotspot list (180-day window), supporting that crash hotspot identification is not missing.

8. **Ministry of Transport TRAMS crashes open data**: https://datagov.mot.go.th/dataset/roadaccident  
   CSV/XLSX years 2019–2026, with a 2026 resource updated in November 2026; **coverage is ministry highway/rural-highway/expressway networks**, not necessarily all Bangkok local streets. Inspect actual fields/date coverage before linking to cameras.

9. **BMA road flood monitoring**: https://floodbangkok.bangkok.go.th/road-flood  
   Official road water level sensor coverage. Another BMA traffic site integrates flood situations/camera images and refreshes sensor data ~5 minutes: https://roadsafety.bangkok.go.th/floodbkk/ . Therefore no independent flood dashboard as primary project.

10. **BMA CCTV installed-location dataset**: https://data.go.th/dataset/bma-cctv  
    Open CSV catalogue; potential for site-bias and camera coverage analysis. Metadata last reviewed 2024; need verify freshness, field names, and whether camera IDs align with 100 cameras.

11. **BMA CCTV operational/repair KPI**: https://dp.bangkok.go.th/mobile/mykpi.php?pid=1700-0830  
    Defines maintenance tracking and repair within 24h. We must distinguish **equipment availability** from **frame usability for automated vehicle analytics**; do not claim BMA has no quality monitoring whatsoever.

### 5.2 External data sources suited to assignment

12. **OSM Overpass API**: https://wiki.openstreetmap.org/wiki/Overpass_API  
    Query roads/highway category, nearby amenities etc. Need verify correct road matching within camera viewing direction rather than blindly choosing the nearest road. Honour OSM attribution/licensing and API fair-use.

13. **Land Development Department Landuse_bkk ArcGIS feature layer**: https://mapportal.ldd.go.th/arcgis/rest/services/Hosted/BKK_gdb/FeatureServer/0  
    Public ArcGIS REST Query, supports JSON/GeoJSON; fields include `lu_code`, `lu_des_th`, `lu_des_en` and district coordinates. Strong source for urban land-use labels. Confirm intended spatial/temporal version and taxonomy.

14. **Open-Meteo Historical Weather API**: https://open-meteo.com/en/docs/historical-weather-api  
    `/v1/archive` hourly weather, historical Aug 2026 coverage; model/reanalysis gridded ~9–25km depending model; **not precise rain sensor at each camera**. Use as approximate covariate, compare with BMA/TMD rainfall records when possible and follow non-commercial terms: https://open-meteo.com/en/terms

15. **iTIC Open Data Archives**: https://itic.longdo.com/opendata/  
    Historical incident and status data: https://itic.longdo.com/opendata/events/ . **Critical availability finding**: downloadable event tar files only 2017–2023 (2023 marked incomplete) at time of research; NOT usable as 2026-08 event ground truth without another endpoint. Some archives are ~1–2 GB. A separate live JSON/RSS feed exists but cannot be assumed to have August 2026 history.

16. **Bangkok city GIS/urban planning open data and GIS docs**: https://data.go.th/dataset/common-data  
    Use as alternative to/comparison with OSM if appropriate; check downloadable actual geometry, not merely dictionary.

17. **Do NOT scrape Google Maps as an extra data source without verifying terms**: favour official structured APIs and open data. Google Maps being existing product also makes generic traffic-pattern mapping weak.

### 5.3 Published evidence on research feasibility

18. **JICA report (Bangkok traffic-count pilot)**: https://openjicareport.jica.go.jp/pdf/12388864.pdf  
    Around Section 4.2 / page 4-37, traffic counting via CCTV compared with manual observations; daytime car recognition was better than motorcycles/large vehicles, nighttime and far-distance performance poorer; minor camera-angle change lowered accuracy. Historical project evidence (not a measurement of current 2026 coverage).

19. **Federal Highway Administration 2022 Traffic Monitoring Guide — motorcycle exposure**: https://www.fhwa.dot.gov/policyinformation/tmguide/tmg_2022/traffic-data-methodologies.cfm  
    To calculate collision/fatality rates and plan counters, motorcycle exposure (e.g., vehicle-miles-traveled) is essential; simple crash counts and a few pictures cannot form this denominator. This is the reasoning behind recommending further **surveys**, not reporting an invented risk rate.

20. **2026 Bangkok CCTV YOLO vehicle classification research**: https://trid.trb.org/View/2712683  
    Compares YOLO versions using CCTV video from three Bangkok bridges to classify vehicles. Therefore novel contribution should not be "we used YOLO to identify cars".

21. **ICCV Workshop 2025, CCTV image quality paper**: https://openaccess.thecvf.com/content/ICCV2025W/VQualA/papers/Han_Understanding_Perceptual_Quality_in_CCTV_Images_A_Benchmark_Dataset_and_ICCVW_2025_paper.pdf  
    Shows CCTV quality has real low-light/occlusion/compression challenges distinct from synthetic standard datasets; basis for an AI-readiness feasibility project.

22. **Bangkok CCTV image-based road-environment classification 2019**: https://www.mdpi.com/2220-9964/8/3/128  
    Existing multi-label CNN research for Bangkok CCTV: rain, wet roads, crowded roads, day/night. Replicating these labels alone is not novel.

23. **Research on motorcycle-intensive weaving areas in Bangkok**: https://www.sciencedirect.com/science/article/pii/S2213624X26002476  
    Uses trajectory-rich UAV **video** to estimate conflicts. It is NOT methodologically equivalent to 10-minute still snapshots; do not use TTC/ETTC without continuous tracks.

## 6. Comparison and decision — possible project directions

### Option A: Generic "Traffic DNA / Clustering"
- Cluster camera average scene congestion by hour/day.
- Very high overlap with existing Google/Longdo/TCAD functionality.
- Seven days and nonrandom cameras; no long-term citywide inference.
- **Current verdict: DE-PRIORITIZE / not preferred.**

### Option B: Road flood / weather detection
- Existing real BMA road-water sensing and map; 2019 Bangkok CCTV road-condition research.
- Detection could be useful only if validating real blind spots or sensor disagreement with matched sensors and weather.
- **Current verdict: RETIRED as standalone main topic.**

### Option C: Urban Vehicle Composition alone
- Which vehicle types are observed in each camera/road/land-use context?
- Scientifically interesting; risk of merely descriptive charts and unvalidated vehicle classifications.
- Useful as the core analysis of the leading candidate, but needs actionable recommendation.

### Option D: CCTV AI-Readiness
- Data quality flags per camera and time; manual and automated image usability labels.
- Operational question: which camera observations are fit for automatic vehicle classification?
- Strong DE/DS/BI, relevant to actual 504 misnamed files and shared capture outage.
- Important caveat: BMA already maintains cameras; novel value is **fitness for analytics** rather than hardware status.
- **Current verdict: best technical fallback if motorcycle recognition fails.**

### Option E: Vehicle Composition + confidence + survey-priority guidance
- Distinct from existing crash-count maps, as it asks where better traffic-exposure collection is needed.
- Must clearly label presence as a sampled visible composition, not flow/absolute crash risk.
- Geography/vehicle mix and image confidence can underpin field survey prioritization.
- **Current verdict: LEADING CANDIDATE, NOT APPROVED.**

## 7. LEADING CANDIDATE (working proposal only)

**Title:** Bangkok Vehicle Mix Intelligence  
**Subtitle:** Reliable CCTV-Based Vehicle Composition and Traffic Survey Prioritization

**Status as of 2026-11-07:** **CANDIDATE / UNDER EVALUATION — NOT SELECTED, APPROVED, COMMITTED OR IMPLEMENTED.**

### Goal
Use the supplied 100-camera/7-day CCTV snapshots to characterize **observed** vehicle composition, assess trustworthiness of camera frames and AI classifications, link camera context with road type/urban land use, and propose which locations and periods deserve **targeted follow-up traffic counts or road-safety site audits**.

### Research questions
1. Which vehicle types are visible across usable cameras and time periods?
2. Which camera sites show relatively high motorcycle presence?
3. How does the *observed* vehicle mix differ by road type, land use and time of day, accounting for camera location/quality?
4. How strongly do image degradation and camera perspective affect vehicle classification accuracy?
5. Which sites merit manual surveys next, and is that prioritization stable under model uncertainty?

### Why this could be useful
- Outputs a short, evidence-backed list of **survey candidates** rather than another traffic heatmap.
- Helps decide where and when manual counting or validated sensors would add information that existing crash/congestion dashboards do not.
- Prevents flawed automated analytics by showing frame usability and confidence.
- Can be extended later into a proper traffic-volume or safety study with continuous video/counter data (not falsely estimated from existing stills).

### Honest constraints
- Cannot claim "road A has X motorcycles per hour" from a 10-minute still-frame count.
- Cannot directly infer speed, route, near misses, traffic flow, safety interventions, or accident *rates*.
- Cannot claim representative citywide patterns or multi-season change.
- Camera location ≠ road segment in frame. Each site requires view direction/road ROI review before spatial enrichment.
- Occupied cameras may see more vehicles during a jam than during moving traffic, creating bias in visible vehicle ratios.
- Data from 2022 government CCTV studies cannot be directly compared as 2026 ground truth.
- Any final survey ranking must use transparent heuristic/criteria, show uncertainty and be labelled "for verification", not "highest crash risk".

### Proposed scope/components (not approved architecture)
1. **DE**: validate/mend image decoding safely, collect the temporal inventory and gaps, derive camera/time metadata; load 3 meaningful independent online sources; spatial/time joins, schema validation, raw-to-curated lineage and reproducible pipeline.
2. **DS/CV**: manually label a stratified sample; baseline YOLO vehicle detection/classification; evaluate motorbike/car distinction by camera and lighting; quantify uncertainty; exploratory road/land-use association; avoid pseudo-replication from correlated images by treating camera/site appropriately.
3. **BI**: dashboard with camera map, by-road/land-use vehicle mix, time windows, coverage/missingness, per-camera AI reliability, downloadable field-survey priority list and explained limitations.
4. **Insights**: 3–5 supported findings and proposed next survey points/times; no causal/policy claim without independent validation.

### Suggested additional data sources to satisfy "3 source" rule
Primary candidate set:
- OSM Overpass: road classification/network.
- LDD ArcGIS Landuse_bkk: residential/commercial/etc land use.
- Open-Meteo: hourly Aug 2026 weather to stratify image quality (coarse model, not precise rain-at-camera fact).

Optional/substitutes:
- BMA CCTV registry to compare sampled cameras with city camera footprint (could reveal selection bias).
- MOT TRAMS 2026 accidents on covered networks (limited; verify exact location/time and avoid risk rate).
- BMA spatial layers / road safety map.

Confirm that actual endpoint requests work, have acceptable usage rights, and each provides genuinely useful features. If assignment requires "scraping" in a stricter sense than plain API acquisition, check PDF/instructor before committing.

### Feasibility gate BEFORE processing entire dataset
- Select **5–10 diverse cameras** (close vs distant, day/night, multiple land use/road classes).
- Stratified hand-label sample frames with classes and frame usability.
- Verify decoding all observed formats, identify real blank files/duplicates, map missing timestamps.
- Compare candidate model precision, recall and F1 for car/motorcycle; review representative false positives/negatives. Set acceptable quantitative thresholds with the team BEFORE cherry-picking.
- Assess how often the image actually shows a measurable road section and motorcycle size is adequate.
- Verify successful geographic matching for road category/land use at pilot sites.
- Check that rain/weather variation during Aug 25–31 exists; no forced rain analysis if not.
- **Go** if quality and category detection meet a predeclared standard and sufficient diverse sites are usable.
- **Pivot** to AI-Readiness (Option D) if vehicle mix is unreliable.

### Proposed tangible deliverables
- A reproducible image + web-data ETL and quality report.
- A labelled evaluation set and confusion matrix/calibration notes.
- A camera-level/time-level analysis dataset with clear column semantics (e.g., motorcycle share **among detected visible vehicles**, not traffic flow).
- Map and dashboard with confidence/missingness.
- Ranked "survey next" recommendations, each with explicit reason and confidence.
- One slide comparing what the existing public systems provide vs what this pilot adds.

## 8. Remaining decisions / unknowns

- Team/topic approval remains pending; no final subject chosen.
- Confirm course grading/dates and the 3 sources vs 1 interactive site rule from original PDF.
- Verify which camera viewpoints actually expose a useful road ROI.
- Validate whether any 2026-08 rain episodes are captured in the seven-day sample.
- Validate motorbike detection at 352×288 before scaling the task.
- Verify OSM road-to-camera matching, land-use code labels, and the sampling biases of 100 sites.
- Verify which online sources are parsable/downloadable and timestamp coverage; **iTIC archive only to 2023**.
- Determine how to describe priority without confusing observed vehicle presence with exposure or crash risk.
- Choose the final project title and scope only after pilot + team discussion.

## 9. Concise handoff to future agent / teammate

> We have **NOT approved a final topic**. Current leading candidate is **Bangkok Vehicle Mix Intelligence: Reliable CCTV-Based Vehicle Composition and Traffic Survey Prioritization**. Supplied dataset is 100 CCTV cameras, 61,319 still frames from Aug 25–31 2026, roughly 10 min intervals and mostly 352×288; 504 PNG-signature files mislabeled .jpg, one inspected blank, and shared Aug 27 morning capture gap. Avoid claiming actual hourly flow, speed, annual trends or collision risk from snapshots.
>
> Generic traffic DNA/congestion overlaps Google/BMA/OTP TCAD; flood detection overlaps BMA water sensors and flood dashboard; accident hotspot dashboards already exist; simple YOLO vehicle classification already researched in Bangkok. Narrow possible contribution: trustworthy observed vehicle mix + road/land-use context + **priority for further field surveys**. Distinguish camera hardware availability from AI-usable image quality. Test feasibility on 5–10 cameras with manual labels before final selection. Extra data providers: OSM Overpass, LDD land-use ArcGIS, Open-Meteo historical Aug 2026 weather; optionally BMA CCTV registry / MOT accident data. Three sources must be useful and satisfy original PDF. Retain citation URLs and caveats in this file. Next action: run pilot and ask team to approve/pivot.


## 10. Rejected Topics & Existing Solutions — 10 หัวข้อที่ไม่นำมาเป็นหัวข้อหลัก

> Added: 2026-11-07, following user request to capture the ten-item comparison with references.
> **Decision level:** Deprioritized or rejected as *standalone main-topic concepts*, not a claim that every technical question is solved worldwide.
> Distinguish (A) live/deployed product, (B) similar government datasets/analytics, (C) published prior research. A paper alone is not evidence an identical operational system exists.

| # | หัวข้อที่น่าสนใจแต่เราไม่เลือกเป็นหัวข้อหลัก | สิ่งที่คิดจะทำ | ระบบ/งานที่พบและแหล่งอ้างอิง | ประเภทความซ้ำและเหตุผลที่ไม่เลือก |
|---|---|---|---|---|
| 1 | **Traffic Congestion Heatmap** | ทำแผนที่ถนนติด/ไม่ติดจาก CCTV | [Google Maps Traffic](https://support.google.com/maps/answer/3092439), [BMA Traffic](https://traffic.bangkok.go.th/) | **ซ้ำกับระบบจริง**: มีข้อมูลสภาพจราจรและภาพ/แผนที่แบบ real-time; งานใหม่เพียงแผนที่รถติดไม่เกิดประโยชน์ชัด |
| 2 | **Traffic DNA / Congestion Pattern Clustering** | จัดกลุ่มถนนที่ติดเวลาเช้า/เย็น/ตลอดวัน | [Google Typical Traffic](https://support.google.com/maps/answer/7565193), [OTP TCAD recurring congestion](https://tcad.otp.go.th/recurrent/congestion) | **ซ้ำบางส่วนกับระบบจริง**: มีการวิเคราะห์รูปแบบความแออัดตามเวลา/ชนิดวัน/ประเภทถนน; clustering เปลี่ยนชื่อกลุ่มเฉย ๆ ยังไม่ใช่คำตอบใหม่ |
| 3 | **Traffic Volume, Density & Speed from CCTV** | นับคันต่อชั่วโมง ความหนาแน่น ความเร็ว | [OTP CCTV-derived Traffic Dataset](https://data.go.th/dataset/otp_66_05) | **ซ้ำกับงานรัฐที่เผยแพร่แล้ว** (ข้อมูลสรุปจากกล้องปี 2022); **ข้อมูลของเราก็ไม่พร้อม** เพราะเป็น snapshot ห่างกัน ~10 นาที ไม่ใช่วิดีโอรถวิ่งผ่าน |
| 4 | **Accident Hotspot Map** | หา/จัดอันดับถนนที่เกิดอุบัติเหตุบ่อย | [BMA Accidents](https://accidents-ttd.bangkok.go.th/), [MOPH RTIDC Hotspots](https://rti.moph.go.th/rtidc/public/index.php/map) | **ซ้ำกับระบบจริง**: มีอันดับ/แผนที่จุดเสี่ยงจากเหตุการณ์อุบัติเหตุแล้ว |
| 5 | **Motorcycle Accident Breakdown** | กราฟพื้นที่/ช่วงเวลาที่มอเตอร์ไซค์เกิดอุบัติเหตุ | [BMA Accidents Dashboard](https://accidents-ttd.bangkok.go.th/dashboard) | **ซ้ำบางส่วนกับระบบจริง**: มีสถิติอุบัติเหตุแยกตามประเภทยานพาหนะอยู่แล้ว; แต่ **motorcycle travel exposure** เป็นคำถามอีกแบบและอาจยังน่าศึกษา |
| 6 | **Road Flood Detection & Alert** | ใช้ CCTV บอก/แจ้งเตือนถนนน้ำท่วม | [BMA Road Flood](https://floodbangkok.bangkok.go.th/road-flood), [BMA Flood Situation + CCTV](https://roadsafety.bangkok.go.th/floodbkk/) | **ซ้ำกับระบบจริง**: มีเซนเซอร์น้ำท่วมถนนและแผนที่รวมกล้อง อัปเดตราวทุก 5 นาที; เว้นแต่พิสูจน์ sensor blind spot ได้อย่างเป็นระบบ |
| 7 | **Rain / Wet-Dry Road / Day-Night Image Classification** | ให้โมเดลจำแนกฝน ถนนเปียก ความมืด รถหนาแน่นจากภาพ | [Bangkok CCTV Road Environment paper (2019)](https://www.mdpi.com/2220-9964/8/3/128) | **ซ้ำกับงานวิจัย**: มี multi-label CNN กับภาพ CCTV ของกรุงเทพฯ วิเคราะห์ rain/wet/dry/day/night/crowding แล้ว; การจำแนก label ซ้ำอย่างเดียวไม่พอ |
| 8 | **Basic AI Vehicle Detection with YOLO** | YOLO ตรวจจับรถยนต์ มอเตอร์ไซค์ รถขนาดใหญ่ | [Bangkok CCTV Vehicle Detection with YOLO (2026)](https://trid.trb.org/View/2712683) | **ซ้ำกับงานวิจัย**: มีงานเปรียบเทียบ YOLOv5/8/12 สำหรับ CCTV สะพาน 3 แห่งในกรุงเทพฯ แล้ว; ตัวตรวจจับเป็นส่วนประกอบได้ แต่ไม่ใช่คำถามวิจัยหลัก |
| 9 | **CCTV Accident Recognition / Alert** | ให้ AI แจ้งเตือนภาพที่เกิดอุบัติเหตุ | [Thai Roadway Surveillance Accident Recognition research (2026)](https://www.mdpi.com/2227-7080/14/7/385) | **ซ้ำกับงานวิจัย** (ไม่ใช่หลักฐานว่าระบบ กทม. deploy แล้ว); ภาพนิ่งทุก 10 นาทีมีโอกาสพลาดเหตุการณ์สั้น ๆ มาก จึงเสี่ยงด้าน feasibility |
| 10 | **CCTV Online/Offline Health Dashboard** | ทำแผนที่กล้องเสีย สัญญาณขาด ใช้งานไม่ได้ | [BMA CCTV Repair/Maintenance KPI](https://dp.bangkok.go.th/mobile/mykpi.php?pid=1700-0830) | **ซ้ำบางส่วนกับระบบจริง**: กทม. ติดตามและซ่อมกล้องอยู่แล้ว; แต่ AI-readiness ของ **เนื้อหาภาพ** เช่น ภาพว่าง เบลอ กลางคืนตรวจรถไม่ได้ เป็นประเด็นต่างออกไป |

### Summary by reason

- **Already exists as a public operational system or dashboard:** 1 Congestion Map; 4 Crash Hotspots; 6 Flood Monitor.
- **Existing capabilities or official analysis substantially overlap:** 2 Traffic DNA clustering; 3 Volume/Density/Speed; 5 Motorcycle Crash Breakdown; 10 Basic Camera Health.
- **Published research already addresses the method/problem:** 7 Rain/Wet Road Classification; 8 YOLO Vehicle Detection; 9 Accident Frame Recognition.
- "Rejected" here means **not a compelling standalone topic given our dataset and user-defined novelty/usefulness bar**. It is not a blanket prohibition on using clustering, object detection or camera QA as components in a more purposeful project.

### Why the CURRENT candidate is not the same as these ten items

**Bangkok Vehicle Mix Intelligence** is still only a **CANDIDATE (not approved)**, distinguished by combining:
1. Visible vehicle-type composition in sampled CCTV frames, rather than claiming true hourly flow.
2. Road/land-use context from spatially joined external sources.
3. Per-camera/per-time image quality and model accuracy checks.
4. Transparent recommendations for **where and when to conduct follow-up manual traffic surveys** and why, *not* a new congestion/crash/flood dashboard.

Its claimed incremental value remains a **hypothesis to validate** with a 5–10 camera manually labelled feasibility pilot. It must not claim a crash-risk rate or that no city has ever implemented such a system.

### Revisit criteria

Only reconsider a rejected standalone topic if new evidence proves a concrete, underserved use case, sufficient temporally/geographically matched data exist, and a user/agency decision would change from the result. Before changing the leading candidate or marking any topic final, discuss/approve it with the team.

---
*This is a factual context/research checkpoint. Statements marked "candidate", "could", "proposed", "suggested", and "feasibility gate" are not completed implementation or validated empirical findings.*
