export const omiConversationFixtures = Object.freeze([
  {
    id: 'omi-fixture-en-001',
    created_at: '2026-08-01T09:00:00.000Z',
    started_at: '2026-08-01T09:00:00.000Z',
    finished_at: '2026-08-01T09:32:00.000Z',
    language: 'en',
    source: 'omi',
    structured: {
      title: 'Desert Ceremony production review',
      overview: 'The client confirmed the venue, requested a curved LED stage with blue lighting, and asked for a revised design before 2026-08-08.',
      action_items: [
        { description: 'Studio must prepare the revised curved LED stage design by 2026-08-08.', completed: false },
        { description: 'Photography should send a shot list for approval.', completed: false }
      ],
      events: []
    },
    transcript_segments: [
      { id: 'en-1', speaker_name: 'Client', text: 'This is for Aster Events and the Desert Ceremony at Nile Hall.', start: 0, end: 7 },
      { id: 'en-2', speaker_name: 'Client', text: 'The budget is 450,000 EGP and we expect 600 guests.', start: 8, end: 15 },
      { id: 'en-3', speaker_name: 'Client', text: 'We need a curved LED stage with blue lighting and branded registration counters.', start: 16, end: 25 },
      { id: 'en-4', speaker_name: 'Account Manager', text: 'Studio must prepare the revised design by 2026-08-08.', start: 26, end: 31 },
      { id: 'en-5', speaker_name: 'Client', text: 'Photography should send a shot list for approval. The supplier access time still needs confirmation.', start: 31, end: 39 }
    ]
  },
  {
    id: 'omi-fixture-ar-001',
    created_at: '2026-08-01T11:00:00.000Z',
    started_at: '2026-08-01T11:00:00.000Z',
    finished_at: '2026-08-01T11:20:00.000Z',
    language: 'ar',
    source: 'omi',
    structured: {
      title: 'مراجعة متطلبات الفعالية',
      overview: 'ناقش العميل متطلبات المسرح والإضاءة والتصوير، وما زال موعد التركيب بحاجة إلى تأكيد.',
      action_items: [{ description: 'لازم فريق الاستوديو يرسل التصميم يوم الثلاثاء القادم.', completed: false }],
      events: []
    },
    transcript_segments: [
      { id: 'ar-1', speaker_name: 'العميل', text: 'نحتاج مسرح بشاشة منحنية وإضاءة زرقاء وهوية الشركة على الخلفية.', start: 0, end: 8 },
      { id: 'ar-2', speaker_name: 'مدير الحساب', text: 'لازم فريق الاستوديو يرسل التصميم يوم الثلاثاء القادم.', start: 9, end: 15 },
      { id: 'ar-3', speaker_name: 'العميل', text: 'موعد التركيب وعدد الحضور يحتاج تأكيد.', start: 16, end: 20 }
    ]
  },
  {
    id: 'omi-fixture-mixed-001',
    created_at: '2026-08-02T08:00:00.000Z',
    started_at: '2026-08-02T08:00:00.000Z',
    finished_at: '2026-08-02T08:14:00.000Z',
    language: 'ar-en',
    source: 'omi',
    structured: {
      title: 'Harbor Launch creative check-in',
      overview: 'The team requested a revised backdrop and AV plan; the final event date was not confirmed.',
      action_items: [{ description: 'Commercial team should confirm the budget ASAP.', completed: false }],
      events: []
    },
    transcript_segments: [
      { id: 'mix-1', speaker_name: 'Client', text: 'بالنسبة لـ Harbor Launch نحتاج new backdrop والـ branding يكون minimal.', start: 0, end: 7 },
      { id: 'mix-2', speaker_name: 'AM', text: 'Commercial team should confirm the budget ASAP.', start: 8, end: 12 },
      { id: 'mix-3', speaker_name: 'Client', text: 'Event date and audiovisual requirements need confirmation.', start: 12, end: 18 }
    ]
  }
]);

