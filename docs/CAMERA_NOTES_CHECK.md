# Camera notes check (direction text in `cctv_info.csv`)

Checked 23 Nov 2026 on all 100 rows of `cctv_info.csv` (columns `location_detail` = Thai,
`location_detail_en` = English). Counting was done by script. The Thai-vs-English comparison was judged by
hand, row by row, so it is a reading of the text, not a measurement.

## Result

| Check | Cameras | How decided |
|---|---|---|
| No direction in either language (no "from" / "towards" place) | **18 of 100** | No มาจาก / มุ่ง in Thai and no from / towards in English |
| Direction in at least one language | 82 | Same rule |
| Direction in both languages | 70 | Same rule |
| …of which Thai and English name a different place or the opposite direction | **16 of 70** | By hand (list below) |
| Thai note cut off mid-word | **48 of 100** | All 51 Thai notes of 26–28 characters were read; 48 stop mid-word, 3 are complete (75, 141, 1112). No Thai note is longer than 28 characters, which points to a length limit in the source system. |

Slide line (suggested): "Camera notes are incomplete: 18 of 100 cameras have no direction text, nearly half
(48) of the Thai notes are cut off mid-word, and for 16 of the 70 cameras with direction text in both languages
the Thai and English name different places. A camera's view cannot be placed on the map from its notes alone."

## 18 cameras with no direction in either language

395, 411, 412, 413, 414, 546, 569, 572, 576, 619, 913, 915, 938, 939, 1028, 1188, 1368, 1589
(place names only, "connect BMAcctv" for 913/915/938/939, "0" or empty English for 546/572/576/1368/1589).

## 16 Thai/English mismatches

A different place is not always an error: both may describe the same road from opposite ends (e.g. 112, 1408).
Only 1060 names the same place in the opposite direction.

| Camera | Thai (as given, may be cut off) | English (as given) | Kind |
|---|---|---|---|
| 26 | รถมาจากแยกเจริญนคร | From Rat Burana Road | different "from" place |
| 32 | รถมาจากแยกตลาดพลู | From Thoet Thai Road | different "from" place |
| 36 | รถมาจากแยกตากสิน | From Mahai Sawan Intersection | different "from" place |
| 68 | รถมาจากแยกแม้นศรี-มุ่งหน้าไ | From Worachak Intersection | different "from" place |
| 82 | รถมาจากแยกหมอเหล็ง-มุ่งหน้า | From Si Ayutthaya Road | different "from" place |
| 123 | รถมาจากแยกรัชดา-สุทธิสาร | From Ratchayothin Intersection | different "from" place |
| 124 | รถมาจากแยกโชคชัย-4 | From Lat Phrao | different "from" place |
| 125 | รถมาจากแยกรัชโยธินมุ่งหน้า | From Sutthisan Intersection | different "from" place |
| 141 | รถมาจากห้าแยกลาดพร้าว-ขาออก | From Ratchawipha Interchange towards Lat Phrao Intersection | different "from" place |
| 1071 | รถมาจากแยกลาดพร้าว | From Soi Phahon Yothin 18 | different "from" place |
| 112 | รถมุ่งหน้าไปแยกห้วยขวาง | From Thiam Ruam Mit Road | Thai "towards", English "from" another place |
| 277 | รถมุ่งหน้าไปแยกพญาไท | From Victory Monument | Thai "towards", English "from" another place |
| 1408 | รถมุ่งไปหน้าไปเทียมร่วมมิต | From Huai Khwang Intersection | Thai "towards", English "from" another place |
| 1039 | รถมุ่งหน้าไปแยกหลานหลวง | From Silom-Naradhiwas Intersection towards Sathon-Naradhiwas Intersection | different "towards" place |
| 604 | ท้ายรถมุ่งหน้าแยกศาลาแดง | Towards Sathon-Naradhiwas Intersection | different "towards" place |
| 1060 | รถมุ่งหน้าไปถนนพระรามที่1 | from Rama 1 Road | same place, opposite direction |

Also worth a look, outside the 70 (one language has a road or area, not a direction place): 529 (Thai
ถนนพุทธมณฑลสาย-2-ขาเข้า, English "From Sala Daeng Intersection") and 1188 (Thai จุดตัดถนนพุทธมณฑลสาย2-…,
English "Ratchathewi Intersection") name places far apart in Bangkok.

## Use in the dashboard

The v2 map shows both texts as given (hover label, camera page) and draws an approximate traffic arrow from the
English text (Thai for camera 1804) for 56 cameras (`scripts/export_v2_directions.py`, see `docs/DASHBOARD_V2.md`).
