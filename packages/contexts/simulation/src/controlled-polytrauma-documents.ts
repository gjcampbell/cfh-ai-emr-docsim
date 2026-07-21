import type { InitialDocumentType, RecordFact } from '@synthetic-emr/contracts';
import { syntheticId } from '@synthetic-emr/domain-kernel';

interface ControlledSection {
  readonly documentType: InitialDocumentType;
  readonly dayOffset: number;
  readonly sectionId: string;
  readonly fields: Readonly<Record<string, string>>;
}

const sections: readonly ControlledSection[] = [
  {
    documentType: 'emergency-department-note',
    dayOffset: 0,
    sectionId: 'emergency-evaluation',
    fields: {
      'chief-complaint':
        'High-speed motor-vehicle collision with left leg deformity, right wrist pain, chest pain, dyspnea, and brief confusion.',
      'medical-decision-making':
        'Trauma evaluation identified an open left tibial shaft fracture, displaced right distal-radius fracture, left rib fractures, small left pneumothorax, pulmonary contusion, and mild traumatic brain injury without intracranial hemorrhage. Intravenous antibiotics, tetanus prophylaxis, splinting, oxygen, and trauma-surgery consultation were initiated.',
      disposition:
        'Admit to the trauma service for chest-tube management, operative fracture stabilization, serial neurovascular checks, pulmonary hygiene, pain control, and rehabilitation assessment.',
    },
  },
  {
    documentType: 'emergency-department-note',
    dayOffset: 0,
    sectionId: 'emergency-course',
    fields: {
      'course-summary':
        'A left thoracostomy tube restored lung expansion. The open tibial wound was covered with a sterile dressing, both injured extremities were immobilized, hemodynamics remained stable, and the patient was transferred to the operating suite after consent.',
    },
  },
  {
    documentType: 'diagnostic-imaging-report',
    dayOffset: 0,
    sectionId: 'imaging-report',
    fields: {
      procedure:
        'Trauma imaging series including CT of the head, cervical spine, chest, abdomen, and pelvis plus radiographs of the left tibia/fibula and right wrist.',
      findings:
        'Open comminuted midshaft left tibial fracture with displacement; displaced intra-articular right distal-radius fracture; left fourth through seventh rib fractures; small left pneumothorax with adjacent pulmonary contusion. No acute intracranial injury, cervical fracture, or solid-organ injury.',
      impression:
        'Multisystem trauma with operative left tibial and right distal-radius fractures, left rib fractures, small pneumothorax, and pulmonary contusion; no acute intracranial or abdominal visceral injury.',
    },
  },
  {
    documentType: 'diagnostic-imaging-report',
    dayOffset: 0,
    sectionId: 'comparison',
    fields: {
      'comparison-study':
        'No prior trauma imaging is available. Post-procedure chest radiograph confirms thoracostomy-tube position and improved left-lung expansion.',
    },
  },
  {
    documentType: 'laboratory-report',
    dayOffset: 0,
    sectionId: 'laboratory-results',
    fields: {
      'test-name': 'Trauma admission complete blood count and comprehensive metabolic panel.',
      'result-value':
        'Hemoglobin 10.8 g/dL, white-blood-cell count 13.2 K/uL, platelets 248 K/uL, creatinine 0.9 mg/dL, potassium 3.8 mmol/L, and lactate 1.7 mmol/L.',
      'reference-range':
        'Controlled adult reference intervals: hemoglobin 12.0–16.0 g/dL, WBC 4.0–11.0 K/uL, platelets 150–400 K/uL, creatinine 0.6–1.2 mg/dL, potassium 3.5–5.1 mmol/L, lactate 0.5–2.2 mmol/L.',
      interpretation:
        'Mild post-traumatic anemia and stress leukocytosis without renal dysfunction, electrolyte emergency, thrombocytopenia, or elevated lactate.',
    },
  },
  {
    documentType: 'laboratory-report',
    dayOffset: 0,
    sectionId: 'laboratory-comment',
    fields: {
      comment:
        'Results were verified and routed to the trauma and orthopedic teams; serial hemoglobin monitoring was ordered because of operative blood-loss risk.',
    },
  },
  {
    documentType: 'procedure-note',
    dayOffset: 0,
    sectionId: 'procedure-details',
    fields: {
      indication:
        'Traumatic left pneumothorax with dyspnea and reduced breath sounds following motor-vehicle collision.',
      'procedure-description':
        'After consent and sterile preparation, local anesthetic was administered and a left lateral thoracostomy tube was placed, connected to suction, secured, and covered with an occlusive dressing.',
      findings:
        'A rush of air was released without significant blood return; post-placement breath sounds and oxygen saturation improved.',
      complications:
        'No immediate bleeding, malposition, hemodynamic instability, or other procedural complication occurred.',
    },
  },
  {
    documentType: 'procedure-note',
    dayOffset: 0,
    sectionId: 'procedure-disposition',
    fields: {
      'post-procedure-disposition':
        'Continue suction, obtain confirmatory chest imaging, monitor output and respiratory status, and reassess for water seal and removal as the pneumothorax resolves.',
    },
  },
  {
    documentType: 'inpatient-admission-history-physical',
    dayOffset: 0,
    sectionId: 'admission-assessment',
    fields: {
      'chief-complaint': 'Multisystem trauma after a high-speed motor-vehicle collision.',
      'history-present-illness':
        'A previously independent working-age adult was restrained in a collision, had brief confusion without persistent loss of consciousness, and arrived with severe left leg, right wrist, and left chest pain plus shortness of breath.',
      'physical-examination':
        'Alert and oriented with slowed recall; left chest tenderness and reduced breath sounds; open left tibial wound with deformity but intact distal perfusion; deformed right wrist with intact finger perfusion and sensation; no abdominal peritoneal signs.',
      'assessment-plan':
        'Admit for orthopedic fixation, open-fracture antibiotics, chest-tube care, respiratory monitoring, multimodal analgesia, venous-thromboembolism prophylaxis, neurocognitive observation, wound care, and early PT/OT evaluation.',
    },
  },
  {
    documentType: 'inpatient-admission-history-physical',
    dayOffset: 0,
    sectionId: 'admission-context',
    fields: {
      'source-of-history':
        'History was obtained from the patient, emergency medical services, and the synthetic trauma record; medication and allergy histories were reconciled with the caregiver.',
    },
  },
  {
    documentType: 'operative-note',
    dayOffset: 1,
    sectionId: 'operative-details',
    fields: {
      'preoperative-diagnosis':
        'Open displaced left tibial shaft fracture and displaced intra-articular right distal-radius fracture.',
      'postoperative-diagnosis':
        'Open displaced left tibial shaft fracture and displaced intra-articular right distal-radius fracture, stabilized without immediate complication.',
      'procedure-performed':
        'Irrigation and debridement with intramedullary fixation of the left tibia and open reduction internal fixation of the right distal radius.',
      'operative-findings':
        'The tibial wound contained limited road debris without gross devitalization; alignment and fixation were satisfactory on fluoroscopy. The distal radius was restored to acceptable length and inclination with stable plate fixation.',
      'estimated-blood-loss': 'Approximately 180 mL; no transfusion was required.',
    },
  },
  {
    documentType: 'operative-note',
    dayOffset: 1,
    sectionId: 'implants-and-specimens',
    fields: {
      'implants-or-specimens':
        'Synthetic left tibial intramedullary nail and right volar wrist plate with screws were placed. No pathologic specimen was submitted.',
    },
  },
  {
    documentType: 'inpatient-progress-note',
    dayOffset: 3,
    sectionId: 'daily-progress',
    fields: {
      'interval-events':
        'Postoperative pain is controlled at rest, chest tube has minimal output with no air leak, oxygen need is decreasing, and distal neurovascular examinations remain intact. Transfer training has begun.',
      assessment:
        'Expected early recovery after fixation of bilateral extremity injuries. Pulmonary contusion and pneumothorax are improving; mild traumatic-brain-injury symptoms and functional dependence still require monitoring and rehabilitation.',
      plan: 'Transition the chest tube to water seal, continue pulmonary hygiene and anticoagulation, maintain left-leg and right-arm weight-bearing restrictions, continue wound surveillance, and advance PT/OT and caregiver training.',
    },
  },
  {
    documentType: 'inpatient-progress-note',
    dayOffset: 3,
    sectionId: 'pending-items',
    fields: {
      'pending-results':
        'Repeat chest radiograph, postoperative hemoglobin, wound reassessment, and therapy recommendations remain pending before rehabilitation transfer.',
    },
  },
  {
    documentType: 'physical-therapy-evaluation',
    dayOffset: 4,
    sectionId: 'functional-evaluation',
    fields: {
      'current-function':
        'The patient requires moderate assistance for bed mobility and transfers, uses a wheelchair for primary mobility, and walks only short protected distances with a platform walker and close assistance.',
      impairments:
        'Pain, left-leg weakness and restricted weight bearing, right-wrist protection, reduced endurance after pulmonary contusion, impaired balance, and slowed dual-task processing after mild traumatic brain injury.',
      'therapy-goals':
        'Transfer with supervision, propel the wheelchair independently, walk 100 feet safely with a platform walker as restrictions permit, negotiate the home entry, and direct the caregiver in safe assistance.',
      'therapy-plan':
        'Daily inpatient mobility training followed by skilled home-health PT for transfer, gait, balance, strengthening, endurance, equipment, fall prevention, and caregiver education.',
    },
  },
  {
    documentType: 'physical-therapy-evaluation',
    dayOffset: 4,
    sectionId: 'equipment-recommendations',
    fields: {
      equipment:
        'Provide a wheelchair with elevating leg rest, platform walker, bedside commode, tub-transfer bench, and gait belt; verify clear pathways and a safe entry plan before discharge home.',
    },
  },
  {
    documentType: 'psychiatry-initial-evaluation',
    dayOffset: 6,
    sectionId: 'psychiatric-evaluation',
    fields: {
      'reason-for-evaluation':
        'Evaluate acute anxiety, intrusive recollections of the collision, sleep disruption, and distress about loss of independence during multisystem-trauma recovery.',
      'mental-status-examination':
        'Alert and fully oriented with cooperative behavior, normal speech, anxious mood, congruent affect, linear thought process, intact reality testing, mild concentration difficulty, and fair insight.',
      'risk-assessment':
        'The patient denies suicidal or homicidal ideation, intent, plan, psychosis, or substance withdrawal. Acute self-harm risk is low; immobility, pain, and trauma-related distress are monitored vulnerabilities.',
      'diagnostic-impression':
        'Acute stress symptoms and adjustment-related anxiety after serious injury; mild traumatic-brain-injury symptoms may contribute to sleep and concentration difficulty.',
      'treatment-plan':
        'Provide trauma-informed supportive therapy, sleep and grounding strategies, symptom monitoring, medication review to reduce delirium risk, caregiver education, and behavioral-health follow-up after discharge.',
    },
  },
  {
    documentType: 'psychiatry-initial-evaluation',
    dayOffset: 6,
    sectionId: 'protective-factors',
    fields: {
      'protective-factor-summary':
        'Protective factors include strong caregiver involvement, future-oriented recovery goals, stable housing, engagement with rehabilitation, and willingness to use crisis resources if risk changes.',
    },
  },
  {
    documentType: 'discharge-summary',
    dayOffset: 10,
    sectionId: 'continuum-transition-summary',
    fields: {},
  },
  {
    documentType: 'ambulatory-consult-note',
    dayOffset: 21,
    sectionId: 'consultation',
    fields: {
      'reason-for-referral':
        'Orthopedic follow-up after left tibial intramedullary fixation and right distal-radius open reduction internal fixation.',
      'consultant-impression':
        'Incisions are healing without drainage, fixation remains aligned, pain is gradually improving, and there is no clinical evidence of deep infection or neurovascular compromise. Mobility remains substantially limited.',
      recommendations:
        'Continue protected left-leg weight bearing and right-wrist precautions, maintain anticoagulation as ordered, continue wound checks and home therapy, repeat radiographs in four weeks, and report fever, drainage, calf pain, or new numbness urgently.',
    },
  },
  {
    documentType: 'ambulatory-consult-note',
    dayOffset: 21,
    sectionId: 'communication',
    fields: {
      recipient:
        'Recommendations were sent to the home-health team, primary-care clinician, physical therapist, and patient caregiver.',
    },
  },
  {
    documentType: 'physical-therapy-progress-note',
    dayOffset: 28,
    sectionId: 'therapy-progress',
    fields: {
      interventions:
        'Practiced wheelchair setup, sit-to-stand and pivot transfers, platform-walker gait, protected lower-extremity exercise, breathing pacing, and caregiver-assisted entry-step sequencing.',
      'patient-response':
        'The patient tolerated treatment with expected leg pain and fatigue, maintained weight-bearing precautions with intermittent cues, and recovered after seated rest without respiratory distress.',
      'goal-progress':
        'Transfers improved from moderate assistance to contact guard, wheelchair propulsion is independent indoors, and platform-walker distance increased from 20 to 65 feet.',
      'next-plan':
        'Progress gait distance and standing balance, reinforce caregiver technique, reassess equipment fit, and coordinate advancement after the next orthopedic review.',
    },
  },
  {
    documentType: 'physical-therapy-progress-note',
    dayOffset: 28,
    sectionId: 'therapy-measures',
    fields: {
      'measure-summary':
        'Five-times sit-to-stand remains deferred because of weight-bearing restrictions; standing tolerance improved from 90 seconds to 4 minutes with the platform walker.',
    },
  },
  {
    documentType: 'mental-health-progress-note',
    dayOffset: 28,
    sectionId: 'behavioral-progress',
    fields: {
      'symptom-update':
        'Nightmares and startle response occur less often, but anxiety increases before travel and orthopedic appointments. The patient denies suicidal ideation, substance misuse, or medication adverse effects.',
      intervention:
        'Reviewed grounding, paced breathing, sleep scheduling, graded exposure to vehicle-related cues, and a written coping plan for pain flares and medical appointments.',
      response:
        'The patient demonstrated both grounding exercises, identified realistic recovery milestones, and agreed to practice brief supported car rides before the next visit.',
      'risk-update':
        'Acute self-harm and violence risk remain low; caregiver support, future orientation, treatment engagement, and crisis contacts remain available.',
      plan: 'Continue weekly trauma-informed therapy, coordinate with primary care and rehabilitation, monitor cognition and sleep, and reassess safety and functional adjustment at each visit.',
    },
  },
  {
    documentType: 'mental-health-progress-note',
    dayOffset: 28,
    sectionId: 'care-coordination',
    fields: {
      'coordination-summary':
        'With documented consent, the home-health nurse and primary-care clinician received an update on improving sleep, persistent travel anxiety, low acute risk, and the follow-up plan.',
    },
  },
  {
    documentType: 'ambulatory-progress-note',
    dayOffset: 35,
    sectionId: 'assessment-and-plan',
    fields: {
      assessment:
        'Recovery after multisystem trauma is progressing slowly. Fracture wounds remain closed, respiratory symptoms have resolved, pain is improving, and functional dependence persists without evidence of hardware infection or new neurovascular deficit.',
      plan: 'Continue home-health nursing and therapy, maintain orthopedic precautions, taper opioid analgesia as tolerated, continue anticoagulation through the ordered stop date, reinforce nutrition and wound surveillance, and transition to outpatient rehabilitation when safe.',
      'follow-up':
        'Orthopedic imaging in two weeks, primary-care follow-up in four weeks, and earlier evaluation for fever, wound drainage, escalating pain, dyspnea, calf swelling, or functional decline.',
    },
  },
  {
    documentType: 'ambulatory-progress-note',
    dayOffset: 35,
    sectionId: 'subjective-and-objective',
    fields: {
      'encounter-summary':
        'Patient and caregiver report improving transfers and appetite, persistent sleep interruption, and adherence to medications and exercises. Examination shows healed wrist incision, dry tibial wound, intact distal perfusion, and safe wheelchair technique.',
    },
  },
];

function dateAt(startDate: string, dayOffset: number): string {
  const date = new Date(`${startDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + dayOffset);
  return `${date.toISOString().slice(0, 10)}T10:00:00-05:00`;
}

export function controlledPolytraumaDocumentFacts(
  episodeId: string,
  startDate: string,
): readonly RecordFact[] {
  return sections
    .filter((section) => Object.keys(section.fields).length > 0)
    .map((section) => {
      const sectionFactId = syntheticId('clinical-document-section', {
        episodeId,
        documentType: section.documentType,
        sectionId: section.sectionId,
      });
      const occurredAt = dateAt(startDate, section.dayOffset);
      return {
        factId: sectionFactId,
        value: {
          kind: 'clinical-document-section' as const,
          sectionFactId,
          documentType: section.documentType,
          occurrenceId: null,
          sectionId: section.sectionId,
          fields: Object.entries(section.fields).map(([fieldId, value]) => ({ fieldId, value })),
        },
        truthStatus: 'true' as const,
        knowledgeStatus: 'known' as const,
        recordStatus: 'documented' as const,
        authorityType: 'narrative' as const,
        confidence: 'deterministic' as const,
        evidenceReferences: [
          `controlled-mvc-polytrauma-${section.documentType}-${section.sectionId}`,
        ],
        occurrenceAt: occurredAt,
        authoredAt: occurredAt,
        effectiveStart: occurredAt,
        effectiveEnd: null,
      };
    });
}
