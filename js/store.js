/* Worksemble Centralized State Store & Relational Seed Data */
window.Worksemble = window.Worksemble || {};

window.Worksemble.Store = (() => {
  const STORAGE_KEY = 'worksemble-v1-state';
  const SCHEMA_VERSION = 2;

  const today = new Date();
  today.setHours(12, 0, 0, 0);

  function toISO(date) {
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  function shiftDate(offsetDays) {
    const d = new Date(today);
    d.setDate(d.getDate() + offsetDays);
    return toISO(d);
  }

  function formatDate(iso) {
    if (!iso) return '—';
    return new Date(iso + 'T12:00:00').toLocaleDateString(window.Worksemble.locale || 'en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function formatShortDate(iso, locale = window.Worksemble.locale || 'en-US') {
    if (!iso) return '—';
    return new Date(iso + 'T12:00:00').toLocaleDateString(locale, { month: 'short', day: 'numeric' });
  }

  function uid(prefix = 'id') {
    return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function createSeed() {
    return {
      schemaVersion: SCHEMA_VERSION,
      role: 'employer', // 'employer' | 'employee' (employer powers the Admin experience)
      activeEmployeeId: 'emp_1',
      route: 'admin_home', // default Admin homepage
      employeeHomeMode: true,
      collapsedGroups: {},
      theme: 'light',
      sidebarOpen: false,
      mobileMoreOpen: false,
      modal: null,
      toast: null,
      globalSearch: '',

      organization: {
        name: 'Northline Group',
        industry: 'Multi-Site Operations & Services',
        timezone: 'UTC+02:00 (Athens / Europe)',
        language: 'English (EN)',
        departments: ['Operations', 'Customer Experience', 'Administration', 'Hospitality & Venue', 'Retail'],
        teams: ['Downtown Hub', 'North Branch', 'Client Desk', 'Core Onboarding']
      },

      employees: [
        {
          id: 'emp_1',
          name: 'Elena Vance',
          initials: 'EV',
          avatarTone: 'blue',
          title: 'Operations Coordinator',
          department: 'Operations',
          team: 'Downtown Hub',
          email: 'elena.vance@northline.demo',
          phone: '+1 (555) 234-8810',
          location: 'Downtown Hub',
          roleLevel: 'Employee',
          status: 'Active',
          joined: shiftDate(-95)
        },
        {
          id: 'emp_2',
          name: 'Marcus Reed',
          initials: 'MR',
          avatarTone: 'yellow',
          title: 'Frontline Specialist',
          department: 'Customer Experience',
          team: 'North Branch',
          email: 'marcus.reed@northline.demo',
          phone: '+1 (555) 234-8824',
          location: 'North Branch',
          roleLevel: 'Employee',
          status: 'Active',
          joined: shiftDate(-14)
        },
        {
          id: 'emp_3',
          name: 'Sofia Lindqvist',
          initials: 'SL',
          avatarTone: 'red',
          title: 'Team Lead — Client Desk',
          department: 'Customer Experience',
          team: 'Client Desk',
          email: 'sofia.l@northline.demo',
          phone: '+1 (555) 234-8839',
          location: 'Downtown Hub',
          roleLevel: 'Team Lead',
          status: 'Active',
          joined: shiftDate(-210)
        },
        {
          id: 'emp_4',
          name: 'Daniel Okafor',
          initials: 'DO',
          avatarTone: 'navy',
          title: 'Service Associate',
          department: 'Hospitality & Venue',
          team: 'Downtown Hub',
          email: 'daniel.o@northline.demo',
          phone: '+1 (555) 234-8845',
          location: 'Downtown Hub',
          roleLevel: 'Employee',
          status: 'Onboarding',
          joined: shiftDate(-5)
        },
        {
          id: 'emp_5',
          name: 'Claire Bennett',
          initials: 'CB',
          avatarTone: 'blue',
          title: 'Administrative Specialist',
          department: 'Administration',
          team: 'Core Onboarding',
          email: 'claire.b@northline.demo',
          phone: '+1 (555) 234-8860',
          location: 'HQ / Hybrid',
          roleLevel: 'Employee',
          status: 'Active',
          joined: shiftDate(-140)
        },
        {
          id: 'emp_6',
          name: 'Lucas Meyer',
          initials: 'LM',
          avatarTone: 'yellow',
          title: 'Retail Lead',
          department: 'Retail',
          team: 'North Branch',
          email: 'lucas.m@northline.demo',
          phone: '+1 (555) 234-8872',
          location: 'North Branch',
          roleLevel: 'Team Lead',
          status: 'Active',
          joined: shiftDate(-180)
        }
      ],

      adminProfile: {
        id: 'admin_1',
        name: 'Alex Morgan',
        initials: 'AM',
        title: 'Workspace Administrator',
        department: 'Administration',
        email: 'alex.morgan@northline.demo',
        phone: '+1 (555) 234-8800',
        location: 'HQ / Multi-Site'
      },

      trainings: [
        {
          id: 'trn_1',
          title: 'Workplace Onboarding & Core Standards',
          description: 'Essential first-week orientation covering workspace tools, communication channels, safety habits, and policy acknowledgment.',
          category: 'Onboarding',
          department: 'All Departments',
          skillName: 'Workplace Orientation',
          durationMin: 12,
          dueDate: shiftDate(3),
          status: 'published',
          assignedTo: ['emp_1', 'emp_2', 'emp_3', 'emp_4', 'emp_5', 'emp_6'],
          updatedAt: shiftDate(-2),
          blocks: [
            {
              id: 'blk_1',
              type: 'text',
              section: 'Welcome & Orientation',
              title: 'How Worksemble Organizes Your Day',
              body: 'Welcome to Northline Group. Instead of scattered documents and repeated questions, all operational procedures, shared files, schedules, and team updates live in one central workspace.'
            },
            {
              id: 'blk_2',
              type: 'video',
              section: 'Welcome & Orientation',
              title: '2-Minute Tour of Site Safety & Escalation',
              body: 'Short walkthrough showing emergency exits, equipment storage, and who to contact for shift or operational support.',
              mediaMeta: 'Video Demo · 02:15 · Captions enabled'
            },
            {
              id: 'blk_3',
              type: 'checklist',
              section: 'First-Day Readiness',
              title: 'Day 1 Setup Checklist',
              items: [
                'Verify your personal profile and emergency contact details',
                'Join your primary department channel in Chatroom',
                'Review your weekly schedule in Calendar'
              ]
            },
            {
              id: 'blk_4',
              type: 'quiz',
              section: 'Knowledge Check',
              title: 'Quick Orientation Check',
              question: 'Where should you look first for official policy documents and company announcements?',
              options: [
                'Ask a coworker over private text message',
                'Check the Space module for shared resources and announcements',
                'Wait for the quarterly printed binder'
              ],
              correctIndex: 1
            },
            {
              id: 'blk_5',
              type: 'ack',
              section: 'Confirmation',
              title: 'Policy Acknowledgment',
              body: 'I confirm that I have reviewed the workplace orientation guidelines and know how to reach my team lead for support.'
            }
          ]
        },
        {
          id: 'trn_2',
          title: 'Customer Escalation & Service Recovery',
          description: 'Practical steps for handling customer concerns consistently across hospitality, retail, and office service desks.',
          category: 'Customer Experience',
          department: 'Customer Experience',
          skillName: 'Service Recovery',
          durationMin: 9,
          dueDate: shiftDate(6),
          status: 'published',
          assignedTo: ['emp_1', 'emp_2', 'emp_3', 'emp_4', 'emp_6'],
          updatedAt: shiftDate(-4),
          blocks: [
            {
              id: 'blk_21',
              type: 'steps',
              section: 'Core Framework',
              title: 'The 4-Step Recovery Sequence',
              items: [
                'Listen actively without interrupting or defending.',
                'Acknowledge the inconvenience and restate the key issue clearly.',
                'Offer an approved resolution within your role limits.',
                'Log the incident in the team Space board or escalate to the Team Lead.'
              ]
            },
            {
              id: 'blk_22',
              type: 'audio',
              section: 'Audio Example',
              title: 'Sample Calm De-escalation Call',
              body: 'Listen to how a team lead handles a delayed delivery inquiry calmly and sets clear next steps.',
              mediaMeta: 'Audio Clip · 01:40'
            },
            {
              id: 'blk_23',
              type: 'quiz',
              section: 'Assessment',
              title: 'Scenario Assessment',
              question: 'When a request exceeds your standard authorization limit, what is the right action?',
              options: [
                'Approve an ad-hoc discount without recording it',
                'Follow the escalation step and loop in the Team Lead immediately',
                'Tell the customer to call back next week'
              ],
              correctIndex: 1
            }
          ]
        },
        {
          id: 'trn_3',
          title: 'Daily Opening & Closing Operational SOP',
          description: 'Standardized checklist and handoff procedure for opening and closing facilities safely.',
          category: 'Operations',
          department: 'Operations',
          skillName: 'Facility Safety & SOP',
          durationMin: 8,
          dueDate: shiftDate(9),
          status: 'published',
          assignedTo: ['emp_1', 'emp_2', 'emp_4', 'emp_6'],
          updatedAt: shiftDate(-6),
          blocks: [
            {
              id: 'blk_31',
              type: 'image',
              section: 'Visual Inspection',
              title: 'Equipment & Counter Readiness Standard',
              body: 'Reference layout showing clean station zones, labeled storage, and safety clearways.',
              mediaMeta: 'Visual Diagram · Facility Standard v2'
            },
            {
              id: 'blk_32',
              type: 'checklist',
              section: 'Closing Verification',
              title: 'End-of-Day Handoff Steps',
              items: [
                'Power down non-essential equipment per safety placard',
                'Complete inventory discrepancy note if stock is below minimum',
                'Confirm all doors and alarm zones before departure'
              ]
            },
            {
              id: 'blk_33',
              type: 'attachment',
              section: 'Reference Files',
              title: 'Emergency Contacts & Facility Quick Card',
              body: 'Downloadable reference card stored in Operations Space.',
              mediaMeta: 'PDF Reference · 240 KB (Demo)'
            }
          ]
        },
        {
          id: 'trn_4',
          title: 'Data Privacy & GDPR Basics for Staff',
          description: 'Draft module covering responsible handling of customer and colleague records.',
          category: 'Compliance',
          department: 'Administration',
          skillName: 'Data Privacy & GDPR',
          durationMin: 10,
          dueDate: null,
          status: 'draft',
          assignedTo: ['emp_3', 'emp_5'],
          updatedAt: shiftDate(-1),
          blocks: [
            {
              id: 'blk_41',
              type: 'text',
              section: 'Principles',
              title: 'Least-Privilege Access & Confidentiality',
              body: 'Only access personal records needed for your assigned duties. Never share exported lists or personal contact details outside authorized channels.'
            },
            {
              id: 'blk_42',
              type: 'ack',
              section: 'Sign-off',
              title: 'Privacy Acknowledgment',
              body: 'I understand my responsibilities for protecting employee and client data.'
            }
          ]
        }
      ],

      // Completion progress per employee: { [empId]: { [trainingId]: { completed: bool, score: number, completedAt: iso, checkedBlocks: {} } } }
      trainingProgress: {
        emp_1: {
          trn_1: { completed: true, score: 100, completedAt: shiftDate(-60), checkedBlocks: {} },
          trn_2: { completed: false, score: null, completedAt: null, checkedBlocks: {}, quizDraft: { blk_23: 0 } },
          trn_3: { completed: true, score: 100, completedAt: shiftDate(-12), checkedBlocks: {} }
        },
        emp_2: {
          trn_1: { completed: true, score: 100, completedAt: shiftDate(-7), checkedBlocks: {} },
          trn_2: { completed: false, score: null, completedAt: null, checkedBlocks: {} },
          trn_3: { completed: false, score: null, completedAt: null, checkedBlocks: {} }
        },
        emp_3: {
          trn_1: { completed: true, score: 100, completedAt: shiftDate(-150), checkedBlocks: {} },
          trn_2: { completed: true, score: 100, completedAt: shiftDate(-90), checkedBlocks: {} }
        },
        emp_4: {
          trn_1: { completed: false, score: null, completedAt: null, checkedBlocks: { blk_3_0: true, blk_3_1: true }, quizDraft: {} },
          trn_2: { completed: false, score: null, completedAt: null, checkedBlocks: {}, quizDraft: {} },
          trn_3: { completed: false, score: null, completedAt: null, checkedBlocks: {}, quizDraft: {} }
        },
        emp_5: {
          trn_1: { completed: true, score: 100, completedAt: shiftDate(-110), checkedBlocks: {} }
        },
        emp_6: {
          trn_1: { completed: true, score: 100, completedAt: shiftDate(-120), checkedBlocks: {} },
          trn_2: { completed: true, score: 100, completedAt: shiftDate(-45), checkedBlocks: {} },
          trn_3: { completed: true, score: 100, completedAt: shiftDate(-20), checkedBlocks: {} }
        }
      },

      templates: [
        {
          id: 'tpl_1',
          title: 'Universal 7-Day New Hire Onboarding',
          industry: 'Cross-Industry',
          type: 'Onboarding',
          durationMin: 15,
          summary: 'Structured Day-1 to Week-1 checklist, policy review, welcome video placeholder, and knowledge check.',
          blocks: [
            { id: 'tb_1', type: 'text', section: 'Welcome', title: 'Company Mission & Team Structure', body: 'Introduce your organization values, team directory, and support contacts.' },
            { id: 'tb_2', type: 'checklist', section: 'Setup', title: 'First-Week Essentials', items: ['Complete account profile', 'Review workspace rules', 'Schedule 1:1 check-in with manager'] },
            { id: 'tb_3', type: 'quiz', section: 'Check', title: 'Onboarding Readiness Quiz', question: 'Who approves schedule change requests?', options: ['Any teammate', 'Your designated manager / Team Lead', 'External vendor'], correctIndex: 1 },
            { id: 'tb_4', type: 'ack', section: 'Sign-off', title: 'Handbook Confirmation', body: 'I acknowledge receipt of the employee onboarding handbook.' }
          ]
        },
        {
          id: 'tpl_2',
          title: 'Hospitality & Food Service Opening SOP',
          industry: 'Hospitality & Food Service',
          type: 'Operations',
          durationMin: 10,
          summary: 'Hygiene verification, station prep steps, visual setup guide, and manager sign-off.',
          blocks: [
            { id: 'tb_21', type: 'steps', section: 'Prep Sequence', title: 'Pre-Opening Station Setup', items: ['Verify hygiene & temperature logs', 'Inspect equipment & calibration', 'Restock service station consumables'] },
            { id: 'tb_22', type: 'image', section: 'Visual Guide', title: 'Counter & Guest Area Standard', body: 'Upload your venue-specific layout photo for consistent setup.', mediaMeta: 'Image Placeholder' },
            { id: 'tb_23', type: 'checklist', section: 'Verification', title: 'Pre-Open Readiness', items: ['POS terminal online', 'Safety exits unobstructed', 'Daily briefing reviewed'] }
          ]
        },
        {
          id: 'tpl_3',
          title: 'Retail POS, Returns & Inventory Accuracy',
          industry: 'Retail & Commercial',
          type: 'Role-Specific',
          durationMin: 12,
          summary: 'Step-by-step checkout workflow, return authorization thresholds, and end-of-shift reconciliation.',
          blocks: [
            { id: 'tb_31', type: 'text', section: 'Checkout Policy', title: 'Standard Payment & Receipt Flow', body: 'Confirm tender completion on screen before handing items and printed/digital receipt.' },
            { id: 'tb_32', type: 'steps', section: 'Returns', title: 'Handling Exchanges & Refunds', items: ['Inspect item condition and receipt window', 'Select return reason code in POS', 'Request supervisor PIN for exceptions'] },
            { id: 'tb_33', type: 'quiz', section: 'Check', title: 'POS Exception Check', question: 'What is required when a return exceeds the standard window?', options: ['Process anyway', 'Supervisor approval', 'Keep no record'], correctIndex: 1 }
          ]
        },
        {
          id: 'tpl_4',
          title: 'Office & Professional Services Client Intake',
          industry: 'Office & Services',
          type: 'Administrative',
          durationMin: 9,
          summary: 'Standard intake checklist, confidentiality reminder, and shared Space filing protocol.',
          blocks: [
            { id: 'tb_41', type: 'steps', section: 'Intake Flow', title: 'New Client Onboarding Workflow', items: ['Capture verified contact & project scope', 'Create shared folder in Team Space', 'Assign kickoff calendar event'] },
            { id: 'tb_42', type: 'attachment', section: 'Templates', title: 'Standard Intake Form Reference', body: 'Attach your organization intake sheet or CRM link.', mediaMeta: 'Document Link' },
            { id: 'tb_43', type: 'ack', section: 'Compliance', title: 'Confidentiality Acknowledgment', body: 'I agree to store client records only in approved workspace folders.' }
          ]
        },
        {
          id: 'tpl_5',
          title: 'Food Safety & Allergen Awareness Acknowledgment',
          industry: 'Hospitality & Food Service',
          type: 'Compliance',
          durationMin: 8,
          summary: 'Allergen duty-of-care briefing, service safeguards checklist, knowledge check, and staff sign-off.',
          blocks: [
            { id: 'tb_51', type: 'text', section: 'Duty of Care', title: 'Why Allergen Control Matters', body: 'Every staff member who takes, prepares, or serves an order shares responsibility for allergen safety. When in doubt, stop and verify with the kitchen lead before serving.' },
            { id: 'tb_52', type: 'checklist', section: 'Service Safeguards', title: 'Allergen Service Checklist', items: ['Confirm guest allergy notes before order entry', 'Flag allergy tickets to the kitchen lead', 'Verify clean utensils and prep zones', 'Confirm the dish with the guest at delivery'] },
            { id: 'tb_53', type: 'quiz', section: 'Knowledge Check', title: 'Allergen Response Check', question: 'A guest reports a severe nut allergy after ordering. What do you do first?', options: ['Serve the dish and mention the risk', 'Flag the order to the kitchen lead and follow the allergen protocol', 'Remove the garnish yourself and serve'], correctIndex: 1 },
            { id: 'tb_54', type: 'ack', section: 'Sign-off', title: 'Allergen Awareness Acknowledgment', body: 'I confirm I understand the allergen protocol and will escalate any uncertainty before serving.' }
          ]
        },
        {
          id: 'tpl_6',
          title: 'Front-of-House Service Sequence',
          industry: 'Hospitality & Food Service',
          type: 'Customer Experience',
          durationMin: 10,
          summary: 'Guest greeting standards, service steps, table reset video placeholder, closing checklist, and quiz.',
          blocks: [
            { id: 'tb_61', type: 'steps', section: 'Service Flow', title: 'Five-Step Guest Service Sequence', items: ['Greet the guest within 30 seconds of arrival', 'Confirm reservation or waitlist details', 'Guide to the table and present menus', 'Check back after the first two bites', 'Thank the guest and invite them back'] },
            { id: 'tb_62', type: 'video', section: 'Visual Standard', title: 'Table Reset in Under Two Minutes', body: 'Short walkthrough of the approved table reset order and hygiene touchpoints.', mediaMeta: 'Video Placeholder · 01:30' },
            { id: 'tb_63', type: 'checklist', section: 'Closing Standard', title: 'End-of-Service Reset Checklist', items: ['Clear glassware and dishes in one trip', 'Wipe table and seating surfaces', 'Reset place settings to the station standard', 'Report any damaged items to the shift lead'] },
            { id: 'tb_64', type: 'quiz', section: 'Knowledge Check', title: 'Service Timing Check', question: 'When should you check back with guests after their food arrives?', options: ['Only if they call you over', 'After the first two bites', 'At the end of the meal'], correctIndex: 1 }
          ]
        },
        {
          id: 'tpl_7',
          title: 'Data Privacy & GDPR Staff Acknowledgment',
          industry: 'Cross-Industry',
          type: 'Compliance',
          durationMin: 6,
          summary: 'Least-privilege data handling briefing, safe-practices checklist, and signed staff acknowledgment.',
          blocks: [
            { id: 'tb_71', type: 'text', section: 'Principles', title: 'Least-Privilege Access & Confidentiality', body: 'Access only the personal data needed for your assigned duties. Never export or forward staff or customer lists outside approved workspace channels.' },
            { id: 'tb_72', type: 'checklist', section: 'Safe Practices', title: 'Handling Personal Data Safely', items: ['Collect only the information the task requires', 'Store files in approved Space folders', 'Report suspected breaches to your privacy contact the same day'] },
            { id: 'tb_73', type: 'ack', section: 'Sign-off', title: 'GDPR Staff Acknowledgment', body: 'I understand my responsibility to protect employee and customer personal data.' }
          ]
        },
        {
          id: 'tpl_8',
          title: 'Emergency Evacuation & Incident Response',
          industry: 'Cross-Industry',
          type: 'Operations',
          durationMin: 9,
          summary: 'Evacuation sequence, assembly point visual guide, incident response check, and sign-off.',
          blocks: [
            { id: 'tb_81', type: 'steps', section: 'Evacuation', title: 'Evacuation Sequence', items: ['Raise the alarm or alert the nearest lead', 'Guide guests and colleagues to the nearest safe exit', 'Proceed to the designated assembly point', 'Report missing persons to the warden — never re-enter'] },
            { id: 'tb_82', type: 'image', section: 'Visual Guide', title: 'Assembly Point & Exit Map', body: 'Show your site-specific exits, extinguishers, and assembly point here.', mediaMeta: 'Image Placeholder' },
            { id: 'tb_83', type: 'quiz', section: 'Knowledge Check', title: 'Incident Response Check', question: 'After evacuating, a colleague is missing. What should you do?', options: ['Re-enter and search alone', 'Report to the fire warden at the assembly point', 'Wait until the drill ends'], correctIndex: 1 },
            { id: 'tb_84', type: 'ack', section: 'Sign-off', title: 'Emergency Procedure Acknowledgment', body: 'I know my evacuation route, assembly point, and warden.' }
          ]
        },
        {
          id: 'tpl_9',
          title: 'Shift Handoff & Daily Reporting Checklist',
          industry: 'Cross-Industry',
          type: 'Operations',
          durationMin: 7,
          summary: 'Structured shift handoff checklist, daily log standard, and a quick exception quiz.',
          blocks: [
            { id: 'tb_91', type: 'checklist', section: 'Handoff', title: 'Shift Handoff Essentials', items: ['Review open items with the incoming colleague', 'Confirm cash / equipment counts match the log', 'Record unresolved issues with owner and next step', 'Sign the shift handoff log'] },
            { id: 'tb_92', type: 'text', section: 'Daily Log', title: 'Writing a Useful Daily Log', body: 'Log facts, not opinions: what happened, what was done, what is still open, and who owns it. Keep entries short enough that a colleague can read them in 30 seconds.' },
            { id: 'tb_93', type: 'quiz', section: 'Knowledge Check', title: 'Handoff Quality Check', question: 'Which entry is the most useful for the next shift?', options: ['Weird night, ask someone', 'Station 3 fridge at 5°C — maintenance called, ticket #448 open, use Station 2', 'Fridge issue, probably fine'], correctIndex: 1 }
          ]
        },
        {
          id: 'tpl_10',
          title: 'Customer De-escalation Playbook',
          industry: 'Retail & Commercial',
          type: 'Customer Experience',
          durationMin: 10,
          summary: 'De-escalation sequence, audio tone sample, and scenario knowledge check for service teams.',
          blocks: [
            { id: 'tb_101', type: 'steps', section: 'De-escalation', title: 'De-escalation Sequence', items: ['Acknowledge the frustration before explaining policy', 'Use a calm, slower tone and the guest’s name', 'Offer two approved options where possible', 'Escalate to the Team Lead if the request exceeds your authority'] },
            { id: 'tb_102', type: 'audio', section: 'Tone Sample', title: 'Calm Phrasing Sample', body: 'Listen to how a lead acknowledges frustration and offers options without over-promising.', mediaMeta: 'Audio Placeholder · 01:15' },
            { id: 'tb_103', type: 'quiz', section: 'Knowledge Check', title: 'Escalation Check', question: 'A customer demands a refund outside policy. What is the right next step?', options: ['Approve it to end the conversation', 'Explain the policy calmly and escalate to the Team Lead', 'Ask them to leave'], correctIndex: 1 }
          ]
        }
      ],

      growthRecords: {
        emp_1: {
          skills: [
            { name: 'Operational Coordination', level: 85 },
            { name: 'Team Onboarding Support', level: 78 },
            { name: 'Incident Escalation', level: 90 }
          ],
          goals: [
            { id: 'g_1', title: 'Complete Service Recovery certification', status: 'In Progress', due: shiftDate(10), trainingId: 'trn_2' },
            { id: 'g_2', title: 'Lead weekly ops briefing for 2 new hires', status: 'Completed', due: shiftDate(-5), completedAt: shiftDate(-5) }
          ],
          milestones: ['Completed Facility SOP with 100% score', '90-Day Operations Contributor'],
          feedback: [
            { date: shiftDate(-14), author: 'Alex Morgan', note: 'Consistent follow-through on closing checklists and proactive support for new hires.' }
          ],
          adminCompensationNote: 'Band B2 · Next structured review scheduled in Q2 (Admin-only record)'
        },
        emp_2: {
          skills: [
            { name: 'Customer Communication', level: 72 },
            { name: 'POS & Inventory Tools', level: 65 },
            { name: 'Facility Readiness', level: 55 }
          ],
          goals: [
            { id: 'g_3', title: 'Finish Opening & Closing SOP training', status: 'In Progress', due: shiftDate(5), trainingId: 'trn_3' }
          ],
          milestones: ['Completed Week-1 Orientation'],
          feedback: [
            { date: shiftDate(-3), author: 'Sofia Lindqvist', note: 'Quickly picked up customer greeting standards; needs practice on closing logs.' }
          ],
          adminCompensationNote: 'Probation review checkpoint at Day 30 (Admin-only record)'
        },
        emp_3: {
          skills: [
            { name: 'Client Escalation Management', level: 95 },
            { name: 'Coaching & Peer Mentoring', level: 88 },
            { name: 'Cross-Team Scheduling', level: 82 }
          ],
          goals: [
            { id: 'g_4', title: 'Author Q1 Client Desk refresher module', status: 'Completed', due: shiftDate(-10), completedAt: shiftDate(-10) }
          ],
          milestones: ['Lead Mentor Badge', '100% Core Curriculum Completed'],
          feedback: [
            { date: shiftDate(-25), author: 'Alex Morgan', note: 'Strong ownership of team communication and escalation quality.' }
          ],
          adminCompensationNote: 'Band C1 Team Lead tier · Eligible for leadership track (Admin-only record)'
        },
        emp_4: {
          skills: [
            { name: 'Workplace Orientation', level: 40 },
            { name: 'Guest Hospitality Basics', level: 50 },
            { name: 'Safety Procedures', level: 35 }
          ],
          goals: [
            { id: 'g_5', title: 'Complete Workplace Onboarding module', status: 'In Progress', due: shiftDate(3), trainingId: 'trn_1' }
          ],
          milestones: ['Joined Downtown Hub Team'],
          feedback: [
            { date: shiftDate(-1), author: 'Elena Vance', note: 'Enthusiastic start; scheduled hands-on shadow session this Thursday.' }
          ],
          adminCompensationNote: 'Initial onboarding phase · Standard entry band (Admin-only record)'
        },
        emp_5: {
          skills: [
            { name: 'Documentation & Policy', level: 92 },
            { name: 'Compliance & GDPR', level: 84 },
            { name: 'Administrative Systems', level: 88 }
          ],
          goals: [
            { id: 'g_6', title: 'Publish updated GDPR refresher draft', status: 'In Progress', due: shiftDate(7), trainingId: 'trn_4' }
          ],
          milestones: ['Workspace Knowledge Steward'],
          feedback: [],
          adminCompensationNote: 'Band B3 · Annual review cycle (Admin-only record)'
        },
        emp_6: {
          skills: [
            { name: 'Retail Merchandising', level: 90 },
            { name: 'POS Reconciliation', level: 94 },
            { name: 'Shift Coordination', level: 86 }
          ],
          goals: [
            { id: 'g_7', title: 'Onboard North Branch seasonal hires', status: 'In Progress', due: shiftDate(14) }
          ],
          milestones: ['100% Assigned Training Completed', 'Zero-Error Audit Quarter'],
          feedback: [],
          adminCompensationNote: 'Band C1 Team Lead tier (Admin-only record)'
        }
      },

      channels: [
        { id: 'ch_1', name: 'general-team', kind: 'Team Channel', topic: 'Company-wide quick coordination & updates', members: ['all'] },
        { id: 'ch_2', name: 'operations-hub', kind: 'Team Channel', topic: 'Daily facility handoffs, inventory & SOPs', members: ['emp_1', 'emp_2', 'emp_4'] },
        { id: 'ch_3', name: 'client-desk', kind: 'Team Channel', topic: 'Customer escalations and service recovery', members: ['emp_1', 'emp_3', 'emp_6'] },
        { id: 'dm_elena', name: 'Elena Vance', kind: 'Direct Message', topic: 'Operations Coordinator · Downtown Hub', peerId: 'emp_1' },
        { id: 'dm_marcus', name: 'Marcus Reed', kind: 'Direct Message', topic: 'Frontline Specialist · North Branch', peerId: 'emp_2' }
      ],

      messages: [
        { id: 'msg_1', channelId: 'ch_1', senderName: 'Alex Morgan', senderRole: 'Admin', time: '09:15', text: 'Good morning team! The updated Customer Escalation training is now live in Development → Training.', attachment: null },
        { id: 'msg_2', channelId: 'ch_1', senderName: 'Sofia Lindqvist', senderRole: 'Team Lead', time: '09:22', text: 'Thanks Alex — I have shared the link with the Client Desk crew for this week.', attachment: null },
        { id: 'msg_3', channelId: 'ch_2', senderName: 'Elena Vance', senderRole: 'Coordinator', time: '10:05', text: 'Morning handoff complete at Downtown Hub. Attached the updated opening checklist PDF.', attachment: 'Opening_Checklist_v2.pdf' },
        { id: 'msg_4', channelId: 'ch_3', senderName: 'Marcus Reed', senderRole: 'Specialist', time: '11:10', text: 'Quick question on return exceptions over $100 — do we log them in Space as well?', attachment: null },
        { id: 'msg_5', channelId: 'dm_elena', senderName: 'Elena Vance', senderRole: 'Coordinator', time: 'Yesterday', text: 'Daniel is ready for his Thursday shadowing session!', attachment: null }
      ],

      spaces: [
        { id: 'spc_all', name: 'All-Hands Workspace', access: 'Public Company', description: 'Company-wide announcements, handbook policies, and shared guides.' },
        { id: 'spc_ops', name: 'Operations & Facilities', access: 'Operations & Leads', description: 'Standard operating procedures, equipment manuals, and opening/closing boards.' },
        { id: 'spc_cx', name: 'Customer Experience Desk', access: 'CX & Retail', description: 'Service scripts, escalation trees, and feedback highlights.' }
      ],

      announcements: [
        { id: 'ann_1', spaceId: 'spc_all', title: 'New Modular Training Library Launched', body: 'All new onboarding and service recovery modules now include interactive checklists and quick quizzes. Check your assigned modules in Training.', author: 'Alex Morgan', date: shiftDate(-1), pinned: true },
        { id: 'ann_2', spaceId: 'spc_ops', title: 'Updated Facility Closing Checklist', body: 'Please review step 3 of the Closing SOP before Friday shifts to ensure inventory notes are logged cleanly.', author: 'Elena Vance', date: shiftDate(-3), pinned: false },
        { id: 'ann_3', spaceId: 'spc_cx', title: 'Q4 Service Quality Recognition', body: 'Kudos to the Client Desk and North Branch teams for maintaining a 96% positive resolution rating this month.', author: 'Sofia Lindqvist', date: shiftDate(-5), pinned: false }
      ],

      spaceDocs: [
        { id: 'doc_1', spaceId: 'spc_all', folder: 'Policies', title: 'Employee Handbook & Code of Conduct', updated: shiftDate(-12), format: 'Document' },
        { id: 'doc_2', spaceId: 'spc_all', folder: 'Policies', title: 'GDPR & Workplace Data Privacy Guide', updated: shiftDate(-4), format: 'Policy PDF' },
        { id: 'doc_3', spaceId: 'spc_ops', folder: 'SOPs', title: 'Equipment Safety & Maintenance Matrix', updated: shiftDate(-6), format: 'Spreadsheet' },
        { id: 'doc_4', spaceId: 'spc_cx', folder: 'Playbooks', title: 'Service Recovery & Escalation Matrix', updated: shiftDate(-2), format: 'Playbook' }
      ],

      spaceNotes: [
        { id: 'note_1', spaceId: 'spc_all', title: 'Weekly Cross-Team Standup Notes', body: 'Focus for this week: finish onboarding check-ins for Daniel and Marcus; finalize Q1 workshop dates.', author: 'Alex Morgan', date: shiftDate(0) },
        { id: 'note_2', spaceId: 'spc_ops', title: 'Supplier Delivery Window Change', body: 'North Branch deliveries move from 08:00 to 09:30 starting next Monday.', author: 'Lucas Meyer', date: shiftDate(-1) }
      ],

      events: [
        { id: 'evt_1', title: 'Weekly Operations Sync', type: 'meeting', date: shiftDate(0), start: '10:00', end: '10:45', location: 'Room A / Video Call', recurrence: 'Weekly', participants: ['emp_1', 'emp_3', 'emp_6'], description: 'Review weekly workload distribution and open handoff items.' },
        { id: 'evt_2', title: 'New Hire Onboarding Workshop', type: 'training', date: shiftDate(1), start: '14:00', end: '15:00', location: 'Downtown Hub', recurrence: 'One-time', participants: ['emp_2', 'emp_4', 'emp_1'], description: 'Interactive walkthrough of Workplace Onboarding & Core Standards.' },
        { id: 'evt_3', title: 'Q4 Compliance Training Deadline', type: 'deadline', date: shiftDate(3), start: '17:00', end: '17:30', location: 'Worksemble Training', recurrence: 'One-time', participants: ['emp_1', 'emp_2', 'emp_3', 'emp_4', 'emp_5', 'emp_6'], description: 'Target date for completing assigned operational modules.' },
        { id: 'evt_4', title: 'All-Hands Quarterly Update', type: 'company', date: shiftDate(5), start: '11:00', end: '12:00', location: 'Main Hall + Stream', recurrence: 'Quarterly', participants: ['emp_1', 'emp_2', 'emp_3', 'emp_4', 'emp_5', 'emp_6'], description: 'Organization-wide milestones, team spotlights, and Q1 priorities.' },
        { id: 'evt_5', title: 'Client Desk Calibration', type: 'meeting', date: shiftDate(2), start: '09:30', end: '10:15', location: 'Video Call', recurrence: 'Bi-weekly', participants: ['emp_1', 'emp_3', 'emp_2'], description: 'Review recent customer recovery cases and update playbook tips.' }
      ],

      tasks: [
        { id: 'tsk_1', title: 'Verify Downtown Hub safety station log', description: 'Check weekly log sheet and attach note in Operations Space.', assigneeId: 'emp_1', team: 'Downtown Hub', priority: 'high', status: 'in_progress', deadline: shiftDate(0), createdAt: shiftDate(-2), completedAt: null },
        { id: 'tsk_2', title: 'Complete Opening & Closing SOP training', description: 'Finish visual guide and closing checklist quiz.', assigneeId: 'emp_2', team: 'North Branch', priority: 'high', status: 'todo', deadline: shiftDate(2), createdAt: shiftDate(-3), completedAt: null },
        { id: 'tsk_3', title: 'Update Client Escalation contact tree', description: 'Add weekend escalation backup contacts.', assigneeId: 'emp_3', team: 'Client Desk', priority: 'medium', status: 'done', deadline: shiftDate(-1), createdAt: shiftDate(-9), completedAt: shiftDate(-2) },
        { id: 'tsk_4', title: 'Finish Day-1 Workplace Orientation module', description: 'Complete checklist and sign acknowledgment step.', assigneeId: 'emp_4', team: 'Downtown Hub', priority: 'high', status: 'todo', deadline: shiftDate(1), createdAt: shiftDate(-3), completedAt: null },
        { id: 'tsk_5', title: 'Draft Q1 GDPR policy summary', description: 'Prepare concise 3-bullet summary for All-Hands Space.', assigneeId: 'emp_5', team: 'Core Onboarding', priority: 'normal', status: 'in_progress', deadline: shiftDate(4), createdAt: shiftDate(-4), completedAt: null },
        { id: 'tsk_6', title: 'Audit North Branch POS training records', description: 'Confirm seasonal staff completed checkout assessment.', assigneeId: 'emp_6', team: 'North Branch', priority: 'medium', status: 'todo', deadline: shiftDate(3), createdAt: shiftDate(-1), completedAt: null },
        { id: 'tsk_7', title: 'Complete Week-1 orientation checklist', description: 'Sign off remaining onboarding checklist items with the shift lead.', assigneeId: 'emp_2', team: 'North Branch', priority: 'normal', status: 'done', deadline: shiftDate(-1), createdAt: shiftDate(-4), completedAt: shiftDate(-1) }
      ],

      notifications: [
        { id: 'ntf_1', category: 'Training', title: 'New training assigned: Service Recovery', detail: 'Assigned to Customer Experience & Operations teams.', time: '25m ago', read: false, route: 'training', targetId: 'trn_2', audience: 'all' },
        { id: 'ntf_2', category: 'Schedule', title: 'Upcoming Event: New Hire Onboarding Workshop', detail: 'Scheduled for tomorrow at 14:00 (Downtown Hub).', time: '1h ago', read: false, route: 'calendar', targetId: 'evt_2', audience: 'all' },
        { id: 'ntf_3', category: 'Tasks', title: 'High-priority task due today', detail: 'Verify Downtown Hub safety station log (Elena Vance).', time: '2h ago', read: false, route: 'workload', targetId: 'tsk_1', audience: 'all' },
        { id: 'ntf_4', category: 'Team & Space', title: 'Pinned announcement in All-Hands Space', detail: 'New Modular Training Library Launched.', time: 'Yesterday', read: true, route: 'space', targetId: 'ann_1', audience: 'all' },
        { id: 'ntf_5', category: 'Approvals', title: 'Draft module awaiting Admin review', detail: 'Data Privacy & GDPR Basics for Staff is ready to publish.', time: 'Yesterday', read: false, route: 'training', targetId: 'trn_4', audience: 'employer' }
      ],

      kpiConfig: {
        showTrainingRate: true,
        showTaskRate: true,
        showActiveStaff: true,
        showUpcomingEvents: true
      },

      // Cross-module development & work history ({ id, date, empId, type, text })
      activityLog: [
        { id: 'act_1', date: shiftDate(-1), empId: 'emp_2', type: 'task', text: 'Completed task “Complete Week-1 orientation checklist”' },
        { id: 'act_2', date: shiftDate(-1), empId: 'emp_4', type: 'feedback', text: 'Received evaluation feedback from Elena Vance' },
        { id: 'act_3', date: shiftDate(-2), empId: 'emp_3', type: 'task', text: 'Completed task “Update Client Escalation contact tree”' },
        { id: 'act_4', date: shiftDate(-2), empId: 'emp_6', type: 'task', text: 'Assigned task “Audit North Branch POS training records”' },
        { id: 'act_5', date: shiftDate(-3), empId: 'emp_2', type: 'feedback', text: 'Received evaluation feedback from Sofia Lindqvist' },
        { id: 'act_6', date: shiftDate(-3), empId: 'emp_4', type: 'goal', text: 'Assigned development goal “Complete Workplace Onboarding module”' },
        { id: 'act_7', date: shiftDate(-7), empId: 'emp_2', type: 'training', text: 'Completed training “Workplace Onboarding & Core Standards”' },
        { id: 'act_8', date: shiftDate(-12), empId: 'emp_1', type: 'training', text: 'Completed training “Daily Opening & Closing Operational SOP”' },
        { id: 'act_9', date: shiftDate(-14), empId: 'emp_1', type: 'feedback', text: 'Received evaluation feedback from Alex Morgan' },
        { id: 'act_10', date: shiftDate(-20), empId: 'emp_6', type: 'training', text: 'Completed training “Daily Opening & Closing Operational SOP”' },
        { id: 'act_11', date: shiftDate(-2), empId: 'emp_2', type: 'training', text: 'Started training “Customer Escalation & Service Recovery”' },
        { id: 'act_12', date: shiftDate(-4), empId: 'emp_1', type: 'task', text: 'Assigned task “Verify Downtown Hub safety station log”' }
      ],

      notifPrefs: {
        trainingAssigned: true,
        scheduleChanges: true,
        taskDeadlines: true,
        spaceAnnouncements: true
      },

      // Transient UI State for subviews
      ui: {
        trainingMode: 'library', // 'library' | 'builder' | 'player'
        editingTrainingId: null,
        builderPreview: false,
        builderTemplateId: null,
        playingTrainingId: null,
        playerPreview: false,
        playerIndex: 0,
        playerHistory: [],
        playerZoom: 1,
        builderModuleId: null,
        previewProgress: { checkedBlocks: {}, quizDraft: {} },
        trainingFilter: 'all',
        templateFilter: 'All',
        personnelQuery: '',
        personnelDept: 'All',
        selectedGrowthEmpId: 'emp_1',
        selectedChannelId: 'ch_1',
        chatDraftAttachment: null,
        chatReplyTo: null,
        chatSearch: '',
        selectedSpaceId: 'spc_all',
        calendarView: 'month', // 'month' | 'week' | 'day'
        calendarCursor: toISO(today),
        calendarFilter: 'all',
        calendarOnlyMine: true,
        notifFilter: 'all',
        settingsTab: 'account',
        reportType: 'training',
        reportRange: '30d',
        reportDept: 'all',
        reportTeam: 'all',
        previewTemplateId: null,
        selectedEventId: null,
        selectedPersonId: null
      }
    };
  }

  let state = loadState();

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (
          parsed &&
          parsed.schemaVersion === SCHEMA_VERSION &&
          !parsed.cloudMode &&
          Array.isArray(parsed.employees) &&
          Array.isArray(parsed.trainings) &&
          Array.isArray(parsed.activityLog)
        ) {
          return parsed;
        }
      }
    } catch (e) {
      // Fallback to seed if storage unavailable or corrupted
    }
    return createSeed();
  }

  function save() {
    // Live cloud state is never written to the demo localStorage key.
    if (state.cloudMode) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      // Ignore storage quota errors in demo mode
    }
  }

  function reset() {
    const currentTheme = state.theme;
    state = createSeed();
    state.theme = currentTheme;
    save();
  }

  /** Replaces the whole state with a hydrated live workspace (cloud mode). UI keys are filled from the seed. */
  function replaceState(nextState) {
    const base = createSeed();
    const next = nextState || {};
    state = {
      ...base,
      ...next,
      ui: { ...base.ui, ...(next.ui || {}) },
      collapsedGroups: { ...(next.collapsedGroups || {}) }
    };
    return state;
  }

  function getState() {
    return state;
  }

  function getActiveEmployee() {
    return state.employees.find(e => e.id === state.activeEmployeeId)
      || state.employees[0]
      || {
        id: '__no_employee__',
        name: (state.adminProfile && state.adminProfile.name) || 'Workspace Member',
        initials: 'WS',
        avatarTone: 'blue',
        title: '',
        department: '',
        team: '',
        email: '',
        roleLevel: 'Employee',
        status: 'Active'
      };
  }

  function getEmployee(id) {
    return state.employees.find(e => e.id === id) || null;
  }

  function getEmployeeTrainingProgress(empId) {
    const assigned = state.trainings.filter(t => t.status === 'published' && (t.assignedTo.includes(empId) || t.assignedTo.includes('all')));
    if (!assigned.length) return { completed: 0, total: 0, pct: 0 };
    const map = state.trainingProgress[empId] || {};
    const completed = assigned.filter(t => map[t.id] && map[t.id].completed).length;
    return { completed, total: assigned.length, pct: Math.round((completed / assigned.length) * 100) };
  }

  function getProgressRecord(empId, trnId) {
    const rec = state.trainingProgress[empId] && state.trainingProgress[empId][trnId];
    return rec || { completed: false, score: null, completedAt: null, checkedBlocks: {}, quizDraft: {} };
  }

  // Shared member skills: union of the directory profile (mirrored from users/{uid}),
  // Growth record, and the signed-in user's own profile. Lowest level is 50, highest wins.
  function getMemberSkills(empId) {
    const merged = new Map();
    const put = list => (Array.isArray(list) ? list : []).forEach(item => {
      const name = typeof item === 'string' ? item.trim() : String((item && item.name) || '').trim();
      if (!name) return;
      const raw = typeof item === 'string' ? 50 : Number(item && item.level);
      const level = Number.isFinite(raw) && raw > 0 ? Math.min(100, Math.round(raw)) : 50;
      const key = name.toLowerCase();
      const prev = merged.get(key);
      if (!prev || level > prev.level) merged.set(key, { name: prev ? prev.name : name, level });
    });
    const emp = (state.employees || []).find(e => e.id === empId);
    if (emp) put(emp.skills);
    const growth = (state.growthRecords && state.growthRecords[empId]) || null;
    if (growth) put(growth.skills);
    const cloud = state.cloud || {};
    if (cloud.profile && cloud.membership && cloud.membership.employeeId === empId) put(cloud.profile.skills);
    return Array.from(merged.values()).sort((a, b) => a.name.localeCompare(b.name));
  }

  function getMemberCertifications(empId) {
    const fromList = list => (Array.isArray(list) ? list : [])
      .map(c => (typeof c === 'string' ? c.trim() : String((c && c.name) || '').trim()))
      .filter(Boolean);
    const names = new Set();
    const emp = (state.employees || []).find(e => e.id === empId);
    if (emp) fromList(emp.certifications).forEach(n => names.add(n));
    const cloud = state.cloud || {};
    if (cloud.profile && cloud.membership && cloud.membership.employeeId === empId) {
      fromList(cloud.profile.certifications).forEach(n => names.add(n));
    }
    return Array.from(names);
  }

  function getAllMemberSkills() {
    const names = new Set();
    (state.employees || []).forEach(emp => getMemberSkills(emp.id).forEach(s => names.add(s.name)));
    Object.values(state.growthRecords || {}).forEach(rec => {
      (Array.isArray(rec && rec.skills) ? rec.skills : []).forEach(s => {
        const name = typeof s === 'string' ? s : s && s.name;
        if (name) names.add(String(name).trim());
      });
    });
    return Array.from(names).filter(Boolean).sort((a, b) => a.localeCompare(b));
  }

  // Levels are per user: 1 + floor(points / 100), where points come from
  // completed trainings (10), completed tasks (5), acquired skills (15),
  // completed goals (20) and certifications (20).
  function computeMemberLevel(empId) {
    const empMap = (state.trainingProgress && state.trainingProgress[empId]) || {};
    const trainingsCompleted = Object.values(empMap).filter(r => r && r.completed).length;
    const tasksCompleted = (state.tasks || []).filter(t => t.assigneeId === empId && t.status === 'done').length;
    const growth = (state.growthRecords && state.growthRecords[empId]) || {};
    const skillsAcquired = getMemberSkills(empId).length;
    const goalsCompleted = (Array.isArray(growth.goals) ? growth.goals : []).filter(g => g && g.status === 'Completed').length;
    const certifications = getMemberCertifications(empId).length;
    const points = trainingsCompleted * 10 + tasksCompleted * 5 + skillsAcquired * 15
      + goalsCompleted * 20 + certifications * 20;
    return {
      level: 1 + Math.floor(points / 100),
      points,
      intoLevel: points % 100,
      needed: 100,
      trainingsCompleted,
      tasksCompleted,
      skillsAcquired,
      goalsCompleted,
      certifications
    };
  }

  // Phases belong to the workspace: they start at the Team's creation date and
  // default to 3 months. Owners/admins can change the length.
  function computePhase() {
    const org = state.organization || {};
    const months = Math.max(1, Math.min(12, Number(org.phaseMonths) || 3));
    const startRaw = org.createdAt ? new Date(org.createdAt) : new Date();
    const start = Number.isNaN(startRaw.getTime()) ? new Date() : startRaw;
    const now = new Date();
    let monthsElapsed = (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth());
    if (now.getDate() < start.getDate()) monthsElapsed -= 1;
    monthsElapsed = Math.max(0, monthsElapsed);
    const number = Math.floor(monthsElapsed / months) + 1;
    const phaseStart = new Date(start);
    phaseStart.setMonth(start.getMonth() + (number - 1) * months);
    const phaseEnd = new Date(phaseStart);
    phaseEnd.setMonth(phaseStart.getMonth() + months);
    const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { number, months, startsAt: iso(phaseStart), endsAt: iso(phaseEnd), label: `Phase ${number}` };
  }

  function ensureProgress(empId, trnId) {
    if (!state.trainingProgress[empId]) state.trainingProgress[empId] = {};
    if (!state.trainingProgress[empId][trnId]) {
      state.trainingProgress[empId][trnId] = { completed: false, score: null, completedAt: null, checkedBlocks: {}, quizDraft: {} };
    }
    const rec = state.trainingProgress[empId][trnId];
    if (!rec.checkedBlocks) rec.checkedBlocks = {};
    if (!rec.quizDraft) rec.quizDraft = {};
    return rec;
  }

  function addActivity({ empId = null, type = 'system', text, date = shiftDate(0) }) {
    state.activityLog.unshift({ id: uid('act'), date, empId, type, text });
  }

  function addNotification({ category, title, detail, route, targetId = null, audience = 'all' }) {
    state.notifications.unshift({
      id: uid('ntf'),
      category,
      title,
      detail,
      time: 'Just now',
      read: false,
      route,
      targetId,
      audience
    });
  }

  return {
    getState,
    save,
    reset,
    replaceState,
    uid,
    shiftDate,
    formatDate,
    formatShortDate,
    getActiveEmployee,
    getEmployee,
    getEmployeeTrainingProgress,
    getProgressRecord,
    getMemberSkills,
    getMemberCertifications,
    getAllMemberSkills,
    computeMemberLevel,
    computePhase,
    ensureProgress,
    addNotification,
    addActivity
  };
})();
