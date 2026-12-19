import { registerInitialStoreSeeder, resetAllLocalData, seedRawDoc } from './localStore';
import { buildSchoolSummaryPayload, computeSchoolSummary, getTodayDateStr } from './schoolSummary';
import type {
  HomeBanner,
  Notice,
  SchoolSettings,
  StudentPublicProfile,
  TeacherPublicProfile,
} from '../types/school';

export const SCHOOL_IMAGES = {
  campusHero: '/src/assets/images/hero_school_campus_1796501622505.jpg',
  scienceFair: '/src/assets/images/banner_science_fair_1796501623432.jpg',
  annualSports: '/src/assets/images/banner_annual_sports_1796501623153.jpg',
  headTeacher: '/src/assets/images/avatar_head_teacher_1796501623365.jpg',
  crestEmblem: '/src/assets/images/school_crest_emblem_1796501622358.jpg',
};

export const DEFAULT_SCHOOL_SETTINGS: SchoolSettings = {
  nameBn: 'প্রভাতী বিদ্যাপীঠ উচ্চ বিদ্যালয়',
  nameEn: 'Provati Bidyapith High School',
  eiin: '108452',
  established: '1986',
  addressBn: '৪২ বিদ্যাঙ্গন রোড, ধানমন্ডি, ঢাকা-১২০৫',
  addressEn: '42 Bidyangon Road, Dhanmondi, Dhaka-1205',
  phone: '+880 1711-004520',
  email: 'info@provatibidyapith.edu.bd',
  website: 'https://provatibidyapith.edu.bd',
  logoUrl: SCHOOL_IMAGES.crestEmblem,
  headTeacherNameBn: 'ড. শামসুন নাহার বেগম',
  headTeacherNameEn: 'Dr. Shamsun Nahar Begum',
  headTeacherPhotoUrl: SCHOOL_IMAGES.headTeacher,
  missionBn:
    'শৃঙ্খলা, নৈতিকতা ও আধুনিক বিজ্ঞানভিত্তিক শিক্ষার সমন্বয়ে প্রতিটি শিক্ষার্থীকে দায়িত্বশীল ও সৃজনশীল নাগরিক হিসেবে গড়ে তোলাই আমাদের মূল লক্ষ্য।',
  missionEn:
    'Our mission is to nurture disciplined, ethical, and scientifically curious students through structured daily evaluation, transparent guardian communication, and modern learning.',
  aboutBn:
    'একক স্কুলের কেন্দ্রীয় ডিজিটাল ব্যবস্থাপনার আওতায় প্রতিটি শ্রেণিকক্ষে বিষয়ভিত্তিক দৈনিক মূল্যায়ন, QR আইডি কার্ডের মাধ্যমে গেটে উপস্থিতি যাচাই এবং অভিভাবকদের কাছে তাৎক্ষণিক তথ্য পৌঁছে দেওয়া হয়।',
  aboutEn:
    'Under our unified single-school management platform, teachers record daily subject evaluations, campus gates verify student entry and exit via QR tokens, and parents stay informed in real time.',
  academicYear: '2026',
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

export const DEFAULT_DEMO_BANNERS: HomeBanner[] = [
  {
    id: 'demo_banner_1',
    titleBn: 'শিক্ষাবর্ষ ২০২৬-এ ডিজিটাল ক্যাম্পাস ও QR উপস্থিতি ব্যবস্থা',
    titleEn: 'Academic Year 2026 Digital Campus & QR Attendance',
    descriptionBn:
      'প্রতিটি শিক্ষার্থীর নিরাপদ প্রবেশ-প্রস্থান, দৈনিক বিষয়ভিত্তিক মূল্যায়ন ও অভিভাবক বার্তা এখন একক কেন্দ্রীয় সিস্টেমে।',
    descriptionEn:
      'Verified campus entry/exit tracking, daily subject evaluations, and instant guardian updates unified in one system.',
    imageUrl: SCHOOL_IMAGES.campusHero,
    order: 1,
    active: true,
  },
  {
    id: 'demo_banner_2',
    titleBn: 'বার্ষিক বিজ্ঞান ও রোবোটিক্স মেলা ২০২৬',
    titleEn: 'Annual Science & Robotics Exhibition 2026',
    descriptionBn:
      'নবম ও দশম শ্রেণির শিক্ষার্থীদের নবায়নযোগ্য জ্বালানি ও স্বয়ংক্রিয় কৃষি প্রকল্প প্রদর্শনী।',
    descriptionEn:
      'Grade 9 & 10 students showcasing solar energy and smart robotics prototypes in the main auditorium.',
    imageUrl: SCHOOL_IMAGES.scienceFair,
    order: 2,
    active: true,
  },
  {
    id: 'demo_banner_3',
    titleBn: 'বার্ষিক ক্রীড়া ও সাংস্কৃতিক প্রতিযোগিতা',
    titleEn: 'Annual Athletic & Cultural Meet',
    descriptionBn:
      'আগামী ১৮ ডিসেম্বর সকাল ৮:৩০ মিনিটে বিদ্যালয়ের কেন্দ্রীয় খেলার মাঠে উদ্বোধনী অনুষ্ঠান।',
    descriptionEn:
      'Opening ceremony on December 18 at 8:30 AM at the central athletic ground.',
    imageUrl: SCHOOL_IMAGES.annualSports,
    order: 3,
    active: true,
  },
];

export const DEFAULT_DEMO_NOTICES: Notice[] = [
  {
    id: 'demo_notice_1',
    titleBn: 'বার্ষিক পরীক্ষা ২০২৬-এর চূড়ান্ত সময়সূচি প্রকাশ',
    titleEn: 'Final Schedule for Annual Examination 2026',
    bodyBn:
      'সকল শ্রেণির বার্ষিক পরীক্ষা আগামী ১০ ডিসেম্বর থেকে শুরু হবে। শিক্ষার্থীদের সকাল ৮:০০ ঘটিকার পূর্বে QR আইডি কার্ডসহ উপস্থিত থাকতে হবে।',
    bodyEn:
      'Annual examinations for all classes begin on December 10. Students must arrive before 8:00 AM carrying their QR Student ID Card.',
    category: 'Important',
    audience: 'All',
    pinned: true,
    publishDate: '2026-12-01',
    status: 'Published',
  },
  {
    id: 'demo_notice_2',
    titleBn: 'শীতকালীন অবকাশ ও বিদ্যালয় ছুটি সংক্রান্ত বিজ্ঞপ্তি',
    titleEn: 'Winter Vacation & Campus Holiday Notice',
    bodyBn:
      'আগামী ২৫ ডিসেম্বর থেকে ৩১ ডিসেম্বর পর্যন্ত শীতকালীন অবকাশ উপলক্ষে বিদ্যালয়ের শ্রেণি কার্যক্রম বন্ধ থাকবে।',
    bodyEn:
      'Regular classes will remain closed from December 25 to December 31 for Winter Vacation.',
    category: 'General',
    audience: 'All',
    pinned: false,
    publishDate: '2026-12-03',
    status: 'Published',
  },
];

export const DEFAULT_DEMO_TEACHERS_PUBLIC: TeacherPublicProfile[] = [
  {
    id: 'demo_teacher_1',
    teacherCode: 'TCH-101',
    roleType: 'teacher',
    nameBn: 'ড. শামসুন নাহার বেগম',
    nameEn: 'Dr. Shamsun Nahar Begum',
    designationBn: 'প্রধান শিক্ষক',
    designationEn: 'Head Teacher',
    subject: 'বাংলা ও প্রশাসন',
    qualification: 'PhD in Education, Dhaka University',
    experience: '২২ বছর / 22 Years',
    joiningDate: '2004-02-01',
    photoUrl: SCHOOL_IMAGES.headTeacher,
    bioBn: '২২ বছরের শিক্ষকতা ও বিদ্যালয় প্রশাসনের অভিজ্ঞতা।',
    bioEn: '22 years of experience in secondary education and academic leadership.',
    assignedClasses: ['Class 10 - A', 'Class 9 - A'],
    status: 'Active',
  },
  {
    id: 'demo_teacher_2',
    teacherCode: 'TCH-102',
    roleType: 'teacher',
    nameBn: 'মোঃ তানভীর আহমেদ',
    nameEn: 'Md. Tanvir Ahmed',
    designationBn: 'সিনিয়র শিক্ষক',
    designationEn: 'Senior Teacher',
    subject: 'গণিত ও পদার্থবিজ্ঞান',
    qualification: 'M.Sc in Applied Mathematics',
    experience: '১২ বছর / 12 Years',
    joiningDate: '2014-03-10',
    bioBn: 'বিজ্ঞান ক্লাব ও গণিত অলিম্পিয়াড সমন্বয়ক।',
    bioEn: 'Coordinator of Science Club and Math Olympiad mentoring.',
    assignedClasses: ['Class 9 - A', 'Class 10 - A'],
    status: 'Active',
  },
  {
    id: 'demo_teacher_3',
    teacherCode: 'TCH-103',
    roleType: 'teacher',
    nameBn: 'ফারহানা ইয়াসমিন',
    nameEn: 'Farhana Yasmin',
    designationBn: 'সহকারী শিক্ষক',
    designationEn: 'Assistant Teacher',
    subject: 'ইংরেজি',
    qualification: 'M.A in English Literature',
    experience: '৭ বছর / 7 Years',
    joiningDate: '2019-01-15',
    bioBn: 'দৈনিক ক্লাসওয়ার্ক ও বিতর্ক ক্লাবের তত্ত্বাবধায়ক।',
    bioEn: 'Supervisor of daily language practice and debate society.',
    assignedClasses: ['Class 8 - A', 'Class 9 - A'],
    status: 'Active',
  },
];

export const DEFAULT_DEMO_STUDENTS_PUBLIC: StudentPublicProfile[] = [
  {
    id: 'demo_student_1',
    studentCode: 'STD-2026-001',
    nameBn: 'রাফসান করিম',
    nameEn: 'Rafsan Karim',
    className: 'Class 9',
    section: 'A',
    roll: '01',
    academicYear: '2026',
    bioBn: 'বিজ্ঞান ও রোবোটিক্স ক্লাব সদস্য',
    bioEn: 'Science & Robotics Club Member',
    status: 'Active',
  },
  {
    id: 'demo_student_2',
    studentCode: 'STD-2026-002',
    nameBn: 'তাসনিম তাবাসসুম',
    nameEn: 'Tasnim Tabassum',
    className: 'Class 9',
    section: 'A',
    roll: '02',
    academicYear: '2026',
    bioBn: 'বিতর্ক ও সাংস্কৃতিক দলনেতা',
    bioEn: 'Debate & Cultural Team Lead',
    status: 'Active',
  },
  {
    id: 'demo_student_3',
    studentCode: 'STD-2026-003',
    nameBn: 'নাফিস ইকবাল',
    nameEn: 'Nafis Iqbal',
    className: 'Class 10',
    section: 'A',
    roll: '04',
    academicYear: '2026',
    bioBn: 'বিদ্যালয় ক্রীড়া দল অধিনায়ক',
    bioEn: 'School Athletics Team Captain',
    status: 'Active',
  },
];

function populateLocalDemoData(actorUid = 'local_super_admin'): void {
  const nowIso = new Date().toISOString();
  const today = getTodayDateStr();

  // 1. School settings
  seedRawDoc('school_settings', 'main', {
    ...DEFAULT_SCHOOL_SETTINGS,
    updatedBy: actorUid,
    updatedAt: nowIso,
  });

  // 2. Banners
  for (const banner of DEFAULT_DEMO_BANNERS) {
    seedRawDoc('home_banners', banner.id, {
      titleBn: banner.titleBn,
      titleEn: banner.titleEn,
      descriptionBn: banner.descriptionBn || '',
      descriptionEn: banner.descriptionEn || '',
      imageUrl: banner.imageUrl,
      order: banner.order,
      active: banner.active,
      createdBy: actorUid,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  // 3. Notices
  for (const notice of DEFAULT_DEMO_NOTICES) {
    seedRawDoc('notices', notice.id, {
      titleBn: notice.titleBn,
      titleEn: notice.titleEn,
      bodyBn: notice.bodyBn,
      bodyEn: notice.bodyEn,
      category: notice.category,
      audience: notice.audience,
      pinned: notice.pinned,
      publishDate: notice.publishDate,
      status: notice.status,
      createdBy: actorUid,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  // 4. Teachers Public + Private + QR Tokens
  const samplePhones = ['+8801711000101', '+8801711000102', '+8801711000103'];
  const teacherUids = ['local_head_teacher', 'local_teacher_1', ''];
  DEFAULT_DEMO_TEACHERS_PUBLIC.forEach((teacher, idx) => {
    seedRawDoc('teacher_public_profiles', teacher.id, {
      teacherCode: teacher.teacherCode,
      roleType: teacher.roleType || 'teacher',
      nameBn: teacher.nameBn,
      nameEn: teacher.nameEn,
      designationBn: teacher.designationBn,
      designationEn: teacher.designationEn,
      subject: teacher.subject,
      qualification: teacher.qualification || '',
      experience: teacher.experience || '',
      joiningDate: teacher.joiningDate || '2020-01-15',
      photoUrl: teacher.photoUrl || '',
      bioBn: teacher.bioBn || '',
      bioEn: teacher.bioEn || '',
      assignedClasses: teacher.assignedClasses || [],
      status: teacher.status,
      updatedBy: actorUid,
      updatedAt: nowIso,
    });
    seedRawDoc('teachers', teacher.id, {
      teacherCode: teacher.teacherCode,
      roleType: idx === 0 ? 'head_teacher' : 'teacher',
      nameBn: teacher.nameBn,
      nameEn: teacher.nameEn,
      designationBn: teacher.designationBn,
      designationEn: teacher.designationEn,
      subject: teacher.subject,
      qualification: teacher.qualification || '',
      experience: teacher.experience || '',
      joiningDate: teacher.joiningDate || '2020-01-15',
      bioBn: teacher.bioBn || '',
      bioEn: teacher.bioEn || '',
      phone: samplePhones[idx] || '+8801711000199',
      email: `${teacher.teacherCode.toLowerCase()}@provatibidyapith.edu.bd`,
      salaryAmount: idx === 0 ? 48000 : 34000,
      assignedClasses: teacher.assignedClasses || [],
      photoUrl: teacher.photoUrl || '',
      ...(teacherUids[idx] ? { ownerUid: teacherUids[idx] } : {}),
      status: teacher.status,
      createdBy: actorUid,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    const tQr = `QR_${teacher.teacherCode.replace(/[^a-zA-Z0-9]/g, '_')}`;
    seedRawDoc('qr_tokens', tQr, {
      token: tQr,
      holderType: idx === 0 ? 'head_teacher' : 'teacher',
      studentId: teacher.id,
      studentCode: teacher.teacherCode,
      nameBn: teacher.nameBn,
      nameEn: teacher.nameEn,
      className: 'Faculty',
      section: teacher.subject.slice(0, 35) || 'Staff',
      roll: teacher.teacherCode,
      designationBn: teacher.designationBn,
      designationEn: teacher.designationEn,
      subject: teacher.subject,
      photoUrl: teacher.photoUrl || '',
      active: true,
      createdBy: actorUid,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  });

  // 5. Students Public + Private + QR Tokens
  const guardianPhones = ['+8801712345001', '+8801712345002', '+8801712345003'];
  const guardianNames = ['করিম উদ্দিন আহমেদ', 'সালমা আক্তার', 'ইকবাল হোসেন'];
  DEFAULT_DEMO_STUDENTS_PUBLIC.forEach((student, idx) => {
    seedRawDoc('student_public_profiles', student.id, {
      studentCode: student.studentCode,
      nameBn: student.nameBn,
      nameEn: student.nameEn,
      className: student.className,
      section: student.section,
      roll: student.roll,
      academicYear: student.academicYear,
      photoUrl: '',
      bioBn: student.bioBn || '',
      bioEn: student.bioEn || '',
      status: student.status,
      updatedBy: actorUid,
      updatedAt: nowIso,
    });

    seedRawDoc('students', student.id, {
      studentCode: student.studentCode,
      admissionNo: `ADM-2026-0${idx + 1}`,
      nameBn: student.nameBn,
      nameEn: student.nameEn,
      photoUrl: '',
      dob: '2011-05-14',
      gender: idx === 1 ? 'Female' : 'Male',
      bloodGroup: idx === 0 ? 'O+' : idx === 1 ? 'A+' : 'B+',
      address: 'Dhanmondi, Dhaka-1205',
      className: student.className,
      section: student.section,
      roll: student.roll,
      academicYear: student.academicYear,
      admissionDate: '2026-01-10',
      guardianName: guardianNames[idx],
      guardianRelation: idx === 1 ? 'Mother' : 'Father',
      guardianPhone: guardianPhones[idx],
      guardianOptIn: true,
      ...(idx === 0
        ? {
            ownerUid: 'local_student_1',
            parentUid: 'local_parent_1',
            portalUserId: 'student1',
            parentPortalUserId: 'parent1',
          }
        : {}),
      status: student.status,
      createdBy: actorUid,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    const tokenStr = `QR_${student.studentCode.replace(/[^a-zA-Z0-9]/g, '_')}`;
    seedRawDoc('qr_tokens', tokenStr, {
      token: tokenStr,
      studentId: student.id,
      studentCode: student.studentCode,
      nameBn: student.nameBn,
      nameEn: student.nameEn,
      className: student.className,
      section: student.section,
      roll: student.roll,
      photoUrl: '',
      active: true,
      createdBy: actorUid,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  });

  // 6. Scanner Devices
  seedRawDoc('scanner_devices', 'gate_entry_01', {
    deviceCode: 'GATE-ENTRY-01',
    name: 'Main Gate Entry Scanner',
    location: 'Main Campus Gate A',
    mode: 'Entry',
    active: true,
    online: true,
    lastSeenAt: nowIso,
    createdBy: actorUid,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  seedRawDoc('scanner_devices', 'gate_exit_01', {
    deviceCode: 'GATE-EXIT-01',
    name: 'Main Gate Exit Scanner',
    location: 'Main Campus Gate B',
    mode: 'Exit',
    active: true,
    online: true,
    lastSeenAt: nowIso,
    createdBy: actorUid,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  // 7. Sample Attendance Events
  seedRawDoc('attendance_events', 'demo_att_1', {
    personType: 'student',
    studentId: 'demo_student_1',
    studentCode: 'STD-2026-001',
    studentNameBn: 'রাফসান করিম',
    studentNameEn: 'Rafsan Karim',
    className: 'Class 9',
    section: 'A',
    date: today,
    timeLabel: '07:55 AM',
    eventType: 'Entry',
    deviceId: 'gate_entry_01',
    deviceName: 'Main Gate Entry Scanner',
    qrToken: 'QR_STD_2026_001',
    operationId: 'demo_op_att_1',
    isLate: false,
    ownerUid: 'local_student_1',
    parentUid: 'local_parent_1',
    recordedBy: actorUid,
    createdAt: nowIso,
  });
  seedRawDoc('attendance_events', 'demo_att_2', {
    personType: 'student',
    studentId: 'demo_student_2',
    studentCode: 'STD-2026-002',
    studentNameBn: 'তাসনিম তাবাসসুম',
    studentNameEn: 'Tasnim Tabassum',
    className: 'Class 9',
    section: 'A',
    date: today,
    timeLabel: '08:02 AM',
    eventType: 'Entry',
    deviceId: 'gate_entry_01',
    deviceName: 'Main Gate Entry Scanner',
    qrToken: 'QR_STD_2026_002',
    operationId: 'demo_op_att_2',
    isLate: false,
    recordedBy: actorUid,
    createdAt: nowIso,
  });

  // 8. Sample Daily Evaluation
  seedRawDoc('daily_evaluations', 'demo_eval_1', {
    date: today,
    className: 'Class 9',
    section: 'A',
    subject: 'গণিত',
    studentId: 'demo_student_1',
    studentCode: 'STD-2026-001',
    studentNameBn: 'রাফসান করিম',
    studentNameEn: 'Rafsan Karim',
    homeworkStatus: 'Done',
    classworkStatus: 'Done',
    participation: 'Good',
    preparation: 'Good',
    behavior: 'Good',
    comment: 'শ্রেণিতে খুব মনোযোগী ছিল।',
    teacherUid: 'local_teacher_1',
    teacherName: 'মোঃ তানভীর আহমেদ',
    operationId: 'demo_op_eval_1',
    ownerUid: 'local_student_1',
    parentUid: 'local_parent_1',
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  // 9. Sample Exam Marks
  seedRawDoc('exam_marks', 'demo_mark_1', {
    examId: 'annual_2026',
    examNameBn: 'বার্ষিক পরীক্ষা ২০২৬',
    examNameEn: 'Annual Exam 2026',
    academicYear: '2026',
    studentId: 'demo_student_1',
    studentCode: 'STD-2026-001',
    studentNameBn: 'রাফসান করিম',
    studentNameEn: 'Rafsan Karim',
    className: 'Class 9',
    section: 'A',
    roll: '01',
    subject: 'গণিত',
    marksObtained: 88,
    fullMarks: 100,
    passMarks: 33,
    grade: 'A+',
    gpa: 5.0,
    published: true,
    ownerUid: 'local_student_1',
    parentUid: 'local_parent_1',
    recordedBy: actorUid,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  seedRawDoc('exam_marks', 'demo_mark_2', {
    examId: 'annual_2026',
    examNameBn: 'বার্ষিক পরীক্ষা ২০২৬',
    examNameEn: 'Annual Exam 2026',
    academicYear: '2026',
    studentId: 'demo_student_1',
    studentCode: 'STD-2026-001',
    studentNameBn: 'রাফসান করিম',
    studentNameEn: 'Rafsan Karim',
    className: 'Class 9',
    section: 'A',
    roll: '01',
    subject: 'ইংরেজি',
    marksObtained: 78,
    fullMarks: 100,
    passMarks: 33,
    grade: 'A',
    gpa: 4.0,
    published: true,
    ownerUid: 'local_student_1',
    parentUid: 'local_parent_1',
    recordedBy: actorUid,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  // 10. Sample Fees & Finance Ledger
  seedRawDoc('student_fees', 'demo_fee_1', {
    studentId: 'demo_student_1',
    studentCode: 'STD-2026-001',
    studentNameBn: 'রাফসান করিম',
    studentNameEn: 'Rafsan Karim',
    className: 'Class 9',
    feeType: 'Monthly_Tuition',
    monthLabel: 'December 2026',
    amountDue: 1800,
    discount: 0,
    fine: 0,
    amountPaid: 1800,
    status: 'Paid',
    receiptNo: 'RCP-2026-1001',
    paymentMethod: 'Cash',
    paidDate: '2026-12-02',
    ownerUid: 'local_student_1',
    parentUid: 'local_parent_1',
    collectedBy: actorUid,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  seedRawDoc('student_fees', 'demo_fee_2', {
    studentId: 'demo_student_2',
    studentCode: 'STD-2026-002',
    studentNameBn: 'তাসনিম তাবাসসুম',
    studentNameEn: 'Tasnim Tabassum',
    className: 'Class 9',
    feeType: 'Monthly_Tuition',
    monthLabel: 'December 2026',
    amountDue: 1800,
    discount: 0,
    fine: 0,
    amountPaid: 0,
    status: 'Unpaid',
    collectedBy: actorUid,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  seedRawDoc('finance_ledger', 'demo_ledger_1', {
    type: 'Income',
    category: 'Tuition Fees',
    description: 'December tuition collection batch #1 (Demo)',
    amount: 1800,
    accountType: 'Cash',
    date: '2026-12-02',
    referenceNo: 'RCP-2026-1001',
    recordedBy: actorUid,
    createdAt: nowIso,
  });
  seedRawDoc('finance_ledger', 'demo_ledger_2', {
    type: 'Expense',
    category: 'Utilities',
    description: 'Electricity bill — Main Academic Building (Demo)',
    amount: 4500,
    accountType: 'Bank',
    date: '2026-12-05',
    referenceNo: 'EXP-2026-204',
    recordedBy: actorUid,
    createdAt: nowIso,
  });

  // 11. Sample Digital Library Book
  seedRawDoc('library_books', 'demo_book_1', {
    titleBn: 'মাধ্যমিক গণিত সহায়িকা ২০২৬',
    titleEn: 'Secondary Mathematics Guide 2026',
    author: 'প্রভাতী একাডেমিক টিম',
    category: 'Textbook',
    description: 'নবম ও দশম শ্রেণির শিক্ষার্থীদের জন্য অনুশীলনী ও সমাধান।',
    visibility: 'Public',
    coverUrl: SCHOOL_IMAGES.scienceFair,
    pdfUrl: 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf',
    pdfFileName: 'math-guide-2026.pdf',
    pdfSizeBytes: 13264,
    published: true,
    createdBy: actorUid,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  // 12. Sample Notification
  seedRawDoc('user_notifications', 'demo_notif_1', {
    recipientUid: 'local_student_1',
    studentId: 'demo_student_1',
    category: 'notice',
    messageTypeKey: 'notice_alert',
    titleBn: 'বার্ষিক পরীক্ষার সময়সূচি প্রকাশিত হয়েছে',
    titleEn: 'Annual Exam Schedule Published',
    bodyBn: 'আগামী ১০ ডিসেম্বর থেকে বার্ষিক পরীক্ষা শুরু হবে। সকাল ৮:০০টার আগে QR আইডি কার্ডসহ উপস্থিত থাকুন।',
    bodyEn: 'Annual exams start on Dec 10. Please arrive before 8:00 AM with your QR ID card.',
    senderName: 'ড. শামসুন নাহার বেগম',
    senderRole: 'head_teacher',
    showPopup: false,
    popupDismissed: true,
    read: false,
    deliveryStatus: 'Sent',
    pushStatus: 'Sent',
    eventTime: nowIso,
    serverSyncTime: nowIso,
    createdAt: nowIso,
  });

  // 13. Central Summary
  const seededSummary = computeSchoolSummary({
    settings: DEFAULT_SCHOOL_SETTINGS,
    students: DEFAULT_DEMO_STUDENTS_PUBLIC,
    teachers: DEFAULT_DEMO_TEACHERS_PUBLIC,
    notices: DEFAULT_DEMO_NOTICES,
    banners: DEFAULT_DEMO_BANNERS,
    attendance: [
      { date: today, eventType: 'Entry', personType: 'student' },
      { date: today, eventType: 'Entry', personType: 'student' },
    ],
    evaluations: [{ date: today }],
  });
  seedRawDoc(
    'school_summary',
    'main',
    buildSchoolSummaryPayload(seededSummary, actorUid, nowIso)
  );
}

registerInitialStoreSeeder(() => populateLocalDemoData('local_super_admin'));

export async function seedSampleSchoolData(_actorUid: string): Promise<void> {
  resetAllLocalData();
}
