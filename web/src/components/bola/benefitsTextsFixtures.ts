// Texts a recruiter gives Bola (1.256.0): a client's benefits in many shapes,
// and look-alikes that are not a client's benefits. All made up: no real
// company, person or salary.

export const B_EN = `Annual leave: 14 days (16 days after 3 years, 18 after 5)
Medical leave: 14 days
Hospitalisation leave: 60 days
Outpatient medical: panel clinics, up to RM1,200 a year
Group hospitalisation & surgical (GHS): room and board RM200/night
Group personal accident (GPA) and group term life (GTL)
Dental: RM300 a year
Optical: RM250 every 2 years
EPF 13%, SOCSO, EIS
Performance bonus: up to 2 months
Working hours: Mon-Fri 8.30am-5.30pm, hybrid 2 days a week`;

export const B_ABBR = `AL 14 / 16 / 18 (by yrs of service)
MC 14
HL 60
OPD RM1,000 p.a.
GHS R&B RM180
GPA, GTL
Dental RM300, optical RM200
EPF 13% / SOCSO / EIS
Transport allce RM300, phone RM100
AWS + variable bonus`;

// Only abbreviations.
export const B_ABBR_PURE = `AL 12 days
MC 14 days
HL 60 days
OPD RM800/yr
GHS (R&B RM150)
GPA & GTL
Spec glasses RM200
Car allce / petrol card
13th mth`;

// Malay only.
export const B_MALAY = `Faedah pekerja:
Cuti tahunan 16 hari
Cuti sakit 14 hari
Cuti hospital 60 hari
Elaun makan RM10 sehari, elaun perjalanan RM200 sebulan
Perubatan: klinik panel
Insurans berkumpulan (hospital & pembedahan)
Bonus tahunan bergantung prestasi`;

export const B_MIXED = `Cuti tahunan 14 hari, MC 14 hari
Elaun perjalanan RM250
Perubatan panel clinic + GHS
KWSP 13%, PERKESO, SIP
Bonus 1-2 bulan ikut prestasi`;

export const B_SG = `Leave: 14 days AL, 14 days outpatient sick leave, 60 days hospitalisation leave
AWS (13th month) + variable bonus
CPF as per statutory
Group insurance: hospitalisation, surgical, term life
Flexible benefits: S$800 a year (dental, optical, wellness)
Transport claims for client visits`;

export const B_MATRIX = `Grade | Annual Leave | MC | Hosp. Leave | Outpatient (RM/yr) | Dental (RM/yr) | Car Allowance
E1-E3 | 14 | 14 | 60 | 800 | 200 | -
E4-E6 | 16 | 14 | 60 | 1,200 | 300 | -
M1-M2 | 18 | 18 | 60 | 2,000 | 500 | 800
M3-M4 | 21 | 18 | 60 | 3,000 | 800 | 1,500
GM | 24 | 22 | 60 | as charged | 1,000 | 2,500`;

// A grade matrix copied from a spreadsheet: tabs, abbreviations only.
export const B_MATRIX_ABBR = [
  "Grd\tAL\tMC\tHL\tOPD\tGHS R&B\tGPA\tGTL",
  "NE1\t12\t14\t60\tRM600\tRM120\t50k\t-",
  "NE2\t14\t14\t60\tRM800\tRM150\t50k\t-",
  "EX1\t16\t18\t60\tRM1.5k\tRM200\t100k\t100k",
  "EX2\t18\t18\t60\tRM2k\tRM250\t150k\t150k",
  "SM\t21\t22\t60\tRM3k\tRM350\t200k\t200k",
].join("\n");

// The company is named in the paste's own heading.
export const B_HEADED = `Northwind Trading Sdn Bhd - Employee Benefits 2027
- Annual leave 14 to 21 days by grade
- Medical leave 14 days, hospitalisation 60 days
- GHS & GPA from day one
- Dental RM400 / optical RM300 a year
- Birthday leave 1 day
- EPF 13% (employer)
- Year-end bonus`;

// --- Negatives -------------------------------------------------------------

export const JD_SHORT_BENEFITS = `Senior Accountant
Location: Shah Alam
Reporting to: Finance Manager

Responsibilities:
- Full set of accounts, month-end closing and reporting
- Prepare GL reconciliations, accruals and prepayments
- Liaise with external auditors and tax agents
- Assist in budgeting and cash flow forecasting

Requirements:
- Degree in Accounting, ACCA/CPA/MIA
- 5+ years experience, audit background preferred
- SAP or AutoCount

Benefits: EPF, SOCSO, medical, annual leave, performance bonus`;

// A job whose duties are all about benefits: the hardest look-alike.
export const JD_BENEFITS_EXEC = `Job title: Compensation & Benefits Executive
Location: Port Klang

What you will do:
- Administer GHS, GPA and GTL policies and handle insurance claims with the broker
- Process monthly EPF, SOCSO, EIS and PCB submissions
- Track annual leave, medical leave and hospitalisation leave balances in the HRIS
- Review allowances and benefit eligibility for new joiners
- Support the annual bonus and increment exercise

What we need:
- Diploma or degree in HR, 3 years in C&B
- Good knowledge of the Employment Act 1955
- Able to start within 1 month`;

export const JD_NO_BENEFITS = `Warehouse Supervisor
Location: Pulau Indah
Shift: rotating, 6 days a week

Responsibilities:
- Supervise 25 pickers and packers across two shifts
- Run cycle counts and keep inventory accuracy above 99.5%
- Enforce safety and 5S on the warehouse floor
- Report daily KPIs to the warehouse manager

Requirements:
- 3+ years supervising in a 3PL or FMCG warehouse
- Forklift licence an advantage
- Comfortable with WMS and Excel`;

// A CV that mentions medical leave, EPF and two of the agency's own clients.
export const CV_MEDICAL = `DANA LIM
HR & Payroll Executive | Petaling Jaya | dana.lim@example.com

EXPERIENCE
HR Executive, Bluewater Logistics (2021 - present)
- Monthly payroll for 180 staff; EPF, SOCSO and EIS submissions
- Managed annual leave and medical leave records in the HR system
- Coordinated GHS insurance renewals and staff medical claims

Career break (Feb - Jun 2020): medical leave after surgery

HR Assistant, Northwind Trading Sdn Bhd (2017 - 2020)
- Onboarding, attendance and allowance claims

EDUCATION
BBA (Human Resource Management), 2017`;

export const EMAIL_THREAD = `From: Bluewater Logistics HR <hr@bluewater.example>
Sent: Tuesday, 15 December 2026 10:12
To: Recruitment
Subject: RE: Ops Manager - 2nd interview

Hi,

Thursday 3pm works for Dana Lim's second interview. Our GM will join. The offer letter will list the benefits (medical, annual leave) and the rest is in the handbook, so no need to send them separately.

Please remind her to bring her latest payslip.

Regards,
HR

-----Original Message-----
From: Recruitment
Sent: Monday, 14 December 2026 17:40
Subject: Ops Manager - 2nd interview

Hi, can we do the second round with Dana Lim on Thursday?`;

// Made-up salary figures: a payslip is pay, not a client's benefits, and is never sent anywhere.
export const PAYSLIP = `PAYSLIP - NOVEMBER 2026
Employee: Dana Lim        Employee No: BW0192
Basic salary              8,500.00
Transport allowance         300.00
Overtime                      0.00
Gross                     8,800.00
EPF (employee 11%)         (968.00)
SOCSO                       (29.75)
EIS                         (11.90)
PCB                        (612.40)
Net pay                   7,177.95`;

export const INTERVIEW_NOTES = `Interview notes - Dana Lim - Ops Manager, Bluewater Logistics
- 8 years in 3PL warehousing, last 3 as ops lead
- Strong on WMS rollouts, managed 40 pickers
- Notice period 2 months, can negotiate to 1
- Asked about hybrid work and medical coverage for family
- Concern: long commute from Klang`;

export const SHORTLIST = `Shortlist - Senior Accountant (Northwind)
1. Dana Lim - 6 yrs, ACCA, Big 4 audit
2. Candidate B - 5 yrs, CPA, SAP FI
3. Candidate C - 7 yrs, MIA, AutoCount
4. Candidate D - 4 yrs, ACCA part-qualified`;

// Made-up salary figures again: a candidate's two offers, compared.
export const OFFERS = `Offer A - Bluewater Logistics: RM9,500 basic, AL 16, medical RM1,500, bonus 2 months, hybrid
Offer B - Contoh Logistik: RM10,200 basic, AL 14, medical panel clinic, bonus 1 month, office-based
Both: EPF 13%, SOCSO`;

export const ABOUT_COMPANY = `Contoh Logistik Sdn Bhd is a Port Klang-based third-party logistics provider founded in 2009. We run 6 warehouses (1.2 million sq ft) across the Klang Valley and Penang, serving FMCG, e-commerce and automotive clients. Services: warehousing, freight forwarding, customs brokerage and last-mile delivery. 850 employees. Our people strategy focuses on safety, training and career growth, with a hybrid work policy for office staff.`;
