import type { SchoolSettings } from '../types/school';

export const SCHOOL_IMAGES = {
  campusHero: '/src/assets/images/hero_school_campus_1796501622505.jpg',
  scienceFair: '/src/assets/images/banner_science_fair_1796501623432.jpg',
  annualSports: '/src/assets/images/banner_annual_sports_1796501623153.jpg',
  headTeacher: '/src/assets/images/avatar_head_teacher_1796501623365.jpg',
  crestEmblem: '/src/assets/images/school_crest_emblem_1796501622358.jpg',
};

export const DEFAULT_SCHOOL_SETTINGS: SchoolSettings = {
  nameBn: 'বিদ্যালয় ব্যবস্থাপনা পোর্টাল',
  nameEn: 'School Management Portal',
  eiin: '',
  established: '',
  addressBn: '',
  addressEn: '',
  phone: '',
  email: '',
  website: '',
  logoUrl: '',
  headTeacherNameBn: '',
  headTeacherNameEn: '',
  headTeacherPhotoUrl: '',
  missionBn: '',
  missionEn: '',
  aboutBn: '',
  aboutEn: '',
  academicYear: String(new Date().getFullYear()),
  lateEntryTime: '08:15',
  earlyExitTime: '13:30',
  duplicateScanWindowSec: 120,
  weeklyHolidays: [5],
  holidayDates: [],
  cloudinaryCloudName: '',
  cloudinaryUploadPreset: '',
  messengerEnabled: true,
  pushEnabled: true,
  messengerPageUsername: '',
  pushConfig: {
    apiKey: '',
    projectId: '',
    vapidKey: '',
    messagingSenderId: '',
    appId: '',
  },
  messageTemplates: {
    studentEntryBn:
      'প্রিয় অভিভাবক, আপনার সন্তান {name} আজ {date} {time}-এ {school}-এ প্রবেশ করেছে।',
    studentExitBn:
      'প্রিয় অভিভাবক, আপনার সন্তান {name} আজ {time}-এ স্কুল ত্যাগ করেছে।{evaluationSummary}',
    staffScanBn:
      'স্কুল এলার্ট: {name} ({designation}) আজ {date} {time}-এ {school}-এ {action} স্ক্যান করেছেন।',
    homeworkIncompleteBn:
      'আপনার সন্তান {name}, {date}-এ {subject} বিষয়ের বাড়ির কাজ সম্পন্ন করেনি। শিক্ষক: {teacher}। বিস্তারিত দেখতে অ্যাপ খুলুন।',
    classAbsentGuardianBn:
      'আপনার সন্তান {name} {date} {subject} ক্লাশে অনুপস্থিত।',
    classAbsentHeadBn:
      '{className} {section} {studentCode} {roll} {name} ক্লাশে অনুপস্থিত।',
    noticeAlertBn:
      'নতুন নোটিশ: {title}। প্রকাশের তারিখ: {date}।',
    directMessageBn:
      '[{subject}] {body} — {sender}',
  },
  messageTemplatesDisabled: {},
  classSubjects: {},
};
