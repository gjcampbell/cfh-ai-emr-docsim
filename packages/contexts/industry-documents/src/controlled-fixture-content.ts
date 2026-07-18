const controlledFixtureContent: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'ambulatory-progress-note': {
    assessment:
      'Type 2 diabetes remains above the individualized glucose target without acute symptoms; hypertension is controlled and the foot examination shows reduced distal sensation without ulceration.',
    plan: 'Continue metformin 1,000 mg by mouth twice daily, reinforce daily foot inspection and carbohydrate consistency, obtain hemoglobin A1c and urine albumin testing, and review results before changing therapy.',
    'follow-up':
      'Return in six weeks for glucose-log review, or sooner for symptomatic hypoglycemia, a new foot wound, persistent readings above 300 mg/dL, or medication intolerance.',
    'encounter-summary':
      'The patient reports fasting glucose readings of 150–190 mg/dL, takes medications as organized by a weekly pillbox, walks with a cane, and denies chest pain, dyspnea, or recent falls.',
  },
  'ambulatory-consult-note': {
    'reason-for-referral':
      'Primary care requested endocrine consultation for persistent hyperglycemia despite adherence to maximally tolerated metformin and nutrition counseling.',
    'consultant-impression':
      'The pattern is most consistent with progressive type 2 diabetes without ketosis; renal function permits current metformin dosing, and mild sensory neuropathy increases foot-care risk.',
    recommendations:
      'Start controlled once-daily basal insulin teaching with home fasting-glucose monitoring, continue metformin, arrange dietitian follow-up, and repeat hemoglobin A1c in three months.',
    recipient:
      'Recommendations were routed to the synthetic primary-care clinician and reviewed with the patient using teach-back, including hypoglycemia recognition and treatment.',
  },
  'inpatient-admission-history-physical': {
    'chief-complaint': 'Fever, right flank pain, nausea, and progressive weakness for two days.',
    'history-present-illness':
      'The patient developed dysuria followed by fever to 38.7 °C, right costovertebral pain, poor oral intake, and lightheadedness. No recent procedure, indwelling catheter, or known resistant infection is reported.',
    'physical-examination':
      'Tired but conversant; temperature 38.4 °C, heart rate 104/min, blood pressure 108/64 mmHg, dry oral mucosa, right costovertebral-angle tenderness, clear lungs, and no focal neurologic deficit.',
    'assessment-plan':
      'Admit for acute pyelonephritis with dehydration. Obtain blood and urine cultures, begin intravenous ceftriaxone and isotonic fluids, monitor renal function and urine output, provide venous-thromboembolism prophylaxis, and narrow antibiotics when susceptibilities return.',
    'source-of-history':
      'History was provided by the patient and reconciled against the synthetic emergency-department medication list; the patient is considered a reliable historian.',
  },
  'inpatient-progress-note': {
    'interval-events':
      'Fever resolved overnight, nausea improved after antiemetic therapy, oral fluids are now tolerated, urine output is adequate, and no hypotension or new oxygen requirement occurred.',
    assessment:
      'Acute pyelonephritis is improving clinically; dehydration and mild prerenal kidney injury are resolving, while blood-culture results remain negative to date.',
    plan: 'Continue ceftriaxone pending urine susceptibilities, stop maintenance fluids after the current bag, repeat basic metabolic panel tomorrow, encourage ambulation, and plan oral antibiotic transition if improvement continues.',
    'pending-results':
      'Final urine culture identification and susceptibility testing are pending; morning creatinine and white-blood-cell count will guide discharge readiness.',
  },
  'emergency-department-note': {
    'chief-complaint': 'Fever, dysuria, vomiting, and right-sided flank pain with weakness.',
    'medical-decision-making':
      'Tachycardia, costovertebral tenderness, pyuria, leukocytosis, and reduced oral intake support pyelonephritis with dehydration. Lactate is not elevated, blood pressure remains stable, and there is no obstructing stone on renal ultrasound.',
    disposition:
      'Admit to the medical service for intravenous antibiotics, hydration, culture follow-up, renal-function monitoring, and reassessment of oral intake.',
    'course-summary':
      'Blood and urine cultures were collected before ceftriaxone. The patient received isotonic fluid and ondansetron, heart rate decreased, nausea improved, and the admitting clinician accepted handoff.',
  },
  'procedure-note': {
    indication:
      'Persistent symptomatic right-knee effusion after activity, with examination and imaging supporting osteoarthritis and no overlying skin infection.',
    'procedure-description':
      'After identity, site, consent, and allergies were confirmed, the lateral knee was prepared using sterile technique. A 20-gauge needle entered the joint space and 18 mL of clear straw-colored fluid was aspirated.',
    findings:
      'Clear nonpurulent synovial fluid was obtained without visible blood; pain and capsular pressure improved immediately after aspiration.',
    complications:
      'No bleeding, vasovagal symptoms, neurovascular change, or other immediate complication occurred; estimated blood loss was less than 1 mL.',
    'post-procedure-disposition':
      'The patient left ambulatory with a cane and instructions for relative rest, ice, dressing removal after 12 hours, and urgent evaluation for fever, redness, drainage, or escalating pain.',
  },
  'operative-note': {
    'preoperative-diagnosis': 'Symptomatic cholelithiasis with recurrent biliary colic.',
    'postoperative-diagnosis': 'Symptomatic cholelithiasis with mild chronic cholecystitis.',
    'procedure-performed': 'Laparoscopic cholecystectomy under general anesthesia.',
    'operative-findings':
      'The gallbladder was mildly thickened with several mobile stones and no perforation or bile spillage. The critical view of safety was obtained before clipping and dividing the cystic structures.',
    'estimated-blood-loss': 'Approximately 15 mL; no transfusion was required.',
    'implants-or-specimens':
      'No implant was placed. The gallbladder and contents were sent as a single synthetic pathology specimen; no drain was left in place.',
  },
  'laboratory-report': {
    'test-name': 'Basic metabolic panel — serum potassium',
    'result-value': '3.2 mmol/L, collected 2026-07-17 at 08:14 and verified on repeat analysis.',
    'reference-range': '3.5–5.1 mmol/L for this controlled adult reference interval.',
    interpretation:
      'Low result. Mild hypokalemia may increase weakness or arrhythmia risk and should be interpreted with renal function, magnesium, medications, symptoms, and electrocardiographic findings.',
    comment:
      'The verified result was electronically routed to the ordering clinician; the specimen showed no material hemolysis and no recollection is required.',
  },
  'diagnostic-imaging-report': {
    procedure:
      'Two-view chest radiography obtained upright for cough and fever; image quality is adequate for interpretation.',
    findings:
      'Cardiomediastinal silhouette is within expected size limits. Patchy left lower-lobe airspace opacity is present without pleural effusion, pneumothorax, pulmonary edema, or acute osseous abnormality.',
    impression:
      'Left lower-lobe airspace opacity is suspicious for pneumonia in the appropriate clinical setting; follow-up imaging after treatment may document clearing.',
    'comparison-study':
      'Compared with the controlled chest radiograph dated 2026-04-02, the left basilar opacity is new and no other significant interval change is identified.',
  },
  'physical-therapy-evaluation': {
    'current-function':
      'Four days after left total-knee arthroplasty, the patient transfers with contact guard, walks 90 feet using a rolling walker, and requires assistance for stairs and lower-body dressing.',
    impairments:
      'Left-knee range of motion is 8–82 degrees with postoperative swelling, quadriceps weakness, guarded weight acceptance, reduced gait speed, and elevated fall risk during turns.',
    'therapy-goals':
      'Within four weeks, independently transfer, walk 300 feet with the least restrictive device, negotiate four steps with a rail, and achieve knee motion of 0–105 degrees for household mobility.',
    'therapy-plan':
      'Provide therapeutic exercise, gait and transfer training, range-of-motion work, edema management, home-exercise instruction, and caregiver safety training three visits weekly for two weeks then twice weekly for two weeks.',
    equipment:
      'Continue the correctly fitted rolling walker; add a shower chair and raised toilet seat until transfers and standing balance improve.',
  },
  'physical-therapy-progress-note': {
    interventions:
      'Completed seated and standing knee exercises, patellar mobility, transfer practice, gait training for 160 feet with a rolling walker, and four-step stair sequencing with one rail.',
    'patient-response':
      'The patient tolerated the session without dizziness or wound drainage; pain increased from 3/10 to 4/10 during flexion and returned to 3/10 after ice and rest.',
    'goal-progress':
      'Transfers improved from contact guard to supervision, walking distance increased by 70 feet, and knee flexion improved from 82 to 94 degrees; stair safety still requires cueing.',
    'next-plan':
      'Progress closed-chain strengthening, reduce upper-extremity reliance on the walker, repeat stair training with the caregiver, and reassess readiness for a cane at the next visit.',
    'measure-summary':
      'Timed Up and Go improved from 24 to 19 seconds using the walker; left-knee active range of motion is 5–94 degrees.',
  },
  'psychiatry-initial-evaluation': {
    'reason-for-evaluation':
      'Evaluation requested for eight weeks of depressed mood, early-morning awakening, reduced interest, poor concentration, and increasing worry after retirement.',
    'mental-status-examination':
      'Alert and fully oriented; cooperative with normal speech, constricted but reactive affect, linear thought process, intact reality testing, fair concentration, and good insight into the need for treatment.',
    'risk-assessment':
      'The patient denies current or past suicidal intent, plan, preparatory behavior, homicidal ideation, psychosis, and firearm access. Acute self-harm risk is assessed as low, with instructions for urgent reassessment if risk changes.',
    'diagnostic-impression':
      'Presentation is consistent with a moderate major depressive episode with anxious distress; there is no current evidence of mania, psychosis, intoxication, or delirium.',
    'treatment-plan':
      'Begin weekly cognitive behavioral therapy, discuss a controlled low-dose selective serotonin reuptake inhibitor with primary care, obtain thyroid testing, reinforce sleep scheduling and activity planning, and follow up in two weeks.',
    'protective-factor-summary':
      'Protective factors include a supportive partner, future-oriented goals, engagement in care, stable housing, responsibility for a pet, and willingness to use the documented crisis plan.',
  },
  'mental-health-progress-note': {
    'symptom-update':
      'Mood remains low on three days this week, but sleep continuity and morning activity have improved; the patient denies panic episodes, substance use, suicidal ideation, and medication adverse effects.',
    intervention:
      'Reviewed the activity schedule, identified all-or-nothing thinking, practiced paced breathing, rehearsed a coping statement, and updated the written plan for worsening symptoms.',
    response:
      'The patient participated actively, generated two balanced alternatives to the automatic thought, demonstrated paced breathing correctly, and committed to two brief social activities before the next session.',
    'risk-update':
      'No suicidal or homicidal ideation, intent, plan, or preparatory behavior is reported. Acute risk remains low; protective supports and crisis contacts are unchanged and available.',
    plan: 'Continue weekly cognitive behavioral therapy, maintain the activity and sleep logs, monitor medication response with primary care, and reassess depressive symptoms and safety at the next visit.',
    'coordination-summary':
      'With documented consent, the synthetic primary-care clinician received a concise update on sleep improvement, absent adverse effects, current low acute risk, and the planned follow-up interval.',
  },
};

export function controlledIndustryFieldValue(documentType: string, fieldId: string): string {
  const value = controlledFixtureContent[documentType]?.[fieldId];
  if (!value) {
    throw new Error(
      `Controlled industry fixture content is missing for ${documentType}/${fieldId}.`,
    );
  }
  return value;
}
