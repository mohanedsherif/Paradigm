export default {
  meta: { title: 'مساحة عمل بارادايم' },
  common: {
    notAvailable: '—',
    loadingWorkspace: 'جارٍ تحميل مساحة العمل…',
    yes: 'نعم', no: 'لا'
  },
  access: {
    checking: 'جارٍ التحقق من الصلاحية…', loadingPortal: 'جارٍ تحميل البوابة…',
    unauthorized: 'غير مصرح بالدخول',
    unauthorizedMessage: 'ليست لديك صلاحية للوصول إلى هذه الصفحة.',
    goToDashboard: 'الانتقال إلى لوحة التحكم',
    sessionExpired: 'انتهت الجلسة',
    sessionExpiredMessage: 'انتهت جلستك. يرجى تسجيل الدخول مرة أخرى.',
    goToSignIn: 'الانتقال إلى تسجيل الدخول',
    permissionRequired: 'صلاحية مطلوبة',
    permissionMessage: 'تتطلب هذه الصفحة الصلاحية <technical>{{permission}}</technical>.'
  },
  empty: {
    defaultTitle: 'لا يوجد محتوى حتى الآن',
    defaultMessage: 'سيظهر النشاط الجديد هنا عند توفره.'
  },
  apiErrors: {
    generic: 'حدث خطأ ما. يرجى المحاولة مرة أخرى.'
  },
  errors: {
    boundaryTitle: 'حدث خطأ ما',
    boundaryMessage: 'واجهت مساحة العمل خطأ غير متوقع. أعد تحميل الصفحة للمحاولة مرة أخرى.',
    reload: 'إعادة تحميل الصفحة',
    goHome: 'الانتقال إلى لوحة التحكم'
  },
  auth: {
    errors: {
      twoFactorEmailUnavailable: 'البريد الإلكتروني للمصادقة الثنائية غير مُعدّ بعد. اطلب من مسؤول النظام إكمال إعداد بريد Microsoft.',
      twoFactorExpired: 'انتهت صلاحية رمز التحقق. يرجى تسجيل الدخول مرة أخرى.',
      twoFactorInvalid: 'رمز التحقق غير صحيح.',
      twoFactorRateLimited: 'تم تجاوز عدد محاولات التحقق المسموح. يرجى تسجيل الدخول مرة أخرى.',
      required: 'البريد الإلكتروني وكلمة المرور مطلوبان.',
      invalidCredentials: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.',
      databaseUnavailable: 'المصادقة غير متاحة مؤقتًا. تحقق من اتصال قاعدة بيانات الإنتاج والترحيلات.',
      tooManyAttempts: 'توجد محاولات تسجيل دخول كثيرة. يرجى المحاولة لاحقًا.',
      disabled: 'هذا الحساب معطّل. تواصل مع مسؤول النظام.',
      inactiveRole: 'لا يملك هذا الحساب دورًا نشطًا. تواصل مع مسؤول النظام.'
    }
  },
  portalActions: {
    uploadMedia: 'رفع وسائط',
    viewUploadActivity: 'عرض نشاط الرفع',
    openCurrentTask: 'فتح المهمة الحالية',
    createPackage: 'إنشاء حزمة',
    createTicket: 'إنشاء تذكرة'
  },
  navigation: {
    sections: {
      Navigation: 'التنقل',
      Workspace: 'مساحة العمل',
      Media_workflow: 'سير عمل الوسائط',
      Activity: 'النشاط',
      Storage: 'التخزين',
      Overview: 'نظرة عامة',
      Team: 'الفريق',
      Media_Workflow: 'سير عمل الوسائط',
      Communication: 'التواصل',
      Operations: 'العمليات'
    }
  },
  portals: {
    studio: {
      title: 'بوابة الاستوديو', breadcrumb: 'الاستوديو',
      nav: { dashboard: 'لوحة التحكم', calendar: 'Calendar', tasks: 'مهامي', requests: 'الطلبات', media: 'مكتبة الوسائط', upload_data: 'رفع البيانات', publish: 'النشر', uploads: 'نشاط الرفع', notifications: 'الإشعارات', archive: 'الأرشيف', trash: 'سلة المحذوفات' },
      pages: { dashboard: 'لوحة تحكم الاستوديو', calendar: 'Calendar', tasks: 'مهامي', requests: 'الطلبات', media: 'مكتبة الوسائط', upload_data: 'رفع البيانات', publish: 'النشر لمسؤول الحساب', uploads: 'نشاط الرفع', notifications: 'الإشعارات', archive: 'الأرشيف', trash: 'سلة المحذوفات' }
    },
    studioAdmin: {
      title: 'بوابة إدارة الاستوديو', breadcrumb: 'إدارة الاستوديو',
      nav: { dashboard: 'لوحة التحكم', calendar: 'Calendar', progress: 'تقدم الاستوديو', events: 'الفعاليات', tasks: 'مهام الفريق', team: 'إدارة الفريق', tasks_assign: 'إسناد مهمة', media: 'مكتبة الوسائط', reviews: 'قائمة المراجعة', pr_approvals: 'موافقات العلاقات العامة', publications: 'نشر الحزم', requests: 'الطلبات', tickets: 'التذاكر', announcements: 'الإعلانات', uploads: 'نشاط الرفع', activity: 'سجلات النشاط', notifications: 'الإشعارات' },
      pages: { dashboard: 'لوحة تحكم إدارة الاستوديو', calendar: 'Calendar', events: 'إدارة فعاليات الاستوديو', tasks: 'مهام فريق الاستوديو', team: 'إدارة فريق الاستوديو', requests: 'طلبات مسؤولي الحسابات', tickets: 'التذاكر', tasks_assign: 'إسناد مهمة للاستوديو', media: 'مكتبة وسائط الاستوديو', progress: 'تقدم الاستوديو', reviews: 'قائمة مراجعة الوسائط والحزم', pr_approvals: 'موافقات حزم العلاقات العامة', publications: 'نشر حزم الاستوديو', announcements: 'إعلانات الاستوديو', uploads: 'نشاط رفع الاستوديو', activity: 'سجلات نشاط الاستوديو', notifications: 'إشعارات إدارة الاستوديو' }
    },
    manager: {
      title: 'بوابة المدير', breadcrumb: 'الإدارة',
      nav: { dashboard: 'لوحة التحكم', calendar: 'Calendar', departments: 'نظرة عامة على الأقسام', tasks: 'كل المهام', assign_task: 'إسناد مهمة', progress: 'تقدم المهام', media: 'نظرة عامة على الوسائط', reports: 'التقارير', activity: 'نشاط الأقسام', notifications: 'الإشعارات' },
      pages: { dashboard: 'لوحة تحكم المدير', calendar: 'Calendar', departments: 'نظرة عامة على الأقسام', tasks: 'كل المهام', assign_task: 'إسناد مهمة', progress: 'تقدم المهام', media: 'نظرة عامة على الوسائط', reports: 'التقارير', activity: 'نشاط الأقسام', notifications: 'الإشعارات' }
    },
    accountManager: {
      title: 'بوابة مسؤول الحساب', breadcrumb: 'إدارة الحسابات',
      nav: { dashboard: 'لوحة التحكم', calendar: 'Calendar', tasks: 'مهامي', team: 'فريق مسؤولي الحسابات', packages: 'الحزم المنشورة', clients_events: 'عملائي / فعالياتي', event_media: 'وسائط الفعاليات', studies: 'الدراسات / المقترحات', comments: 'التعليقات', studio_requests: 'طلب من الاستوديو', photographer_uploads: 'رفع صور المصور', photographer_tasks: 'مهام المصورين', requests: 'طلباتي', photo_updates: 'طلبات تحديث الصور' },
      pages: { dashboard: 'لوحة تحكم مسؤول الحساب', calendar: 'Calendar', tasks: 'مهامي', team: 'فريق مسؤولي الحسابات', packages: 'الحزم المنشورة', clients_events: 'عملائي / فعالياتي', event_media: 'وسائط الفعاليات', studies: 'الدراسات / المقترحات', comments: 'التعليقات', studio_requests: 'طلب من الاستوديو', photographer_uploads: 'رفع صور المصور', photographer_tasks: 'مهام المصورين', requests: 'طلباتي', photo_updates: 'طلبات تحديث الصور' }
    },
    accountManagerAdmin: {
      title: 'بوابة إدارة مسؤولي الحسابات', breadcrumb: 'إدارة قسم الحسابات',
      nav: { dashboard: 'لوحة التحكم', calendar: 'Calendar', team: 'فريق مسؤولي الحسابات', tasks: 'مهام الفريق', assign_task: 'إسناد مهمة لمسؤول حساب', photographer_tasks: 'مهام المصورين', clients_events: 'نظرة عامة على العملاء / الفعاليات', pending_photo_updates: 'تحديثات الصور المعلقة', approval_history: 'سجل الموافقات', logs: 'سجلات نشاط الفريق' },
      pages: { dashboard: 'لوحة تحكم إدارة مسؤولي الحسابات', calendar: 'Calendar', team: 'فريق مسؤولي الحسابات', tasks: 'مهام الفريق', assign_task: 'إسناد مهمة لمسؤول حساب', photographer_tasks: 'مهام المصورين', clients_events: 'نظرة عامة على العملاء / الفعاليات', pending_photo_updates: 'تحديثات الصور المعلقة', approval_history: 'سجل الموافقات', logs: 'سجلات نشاط الفريق' }
    },
    admin: {
      title: 'بوابة مسؤول النظام / تقنية المعلومات', breadcrumb: 'إدارة النظام',
      nav: { dashboard: 'لوحة التحكم', calendar: 'Calendar', users: 'إدارة المستخدمين', tasks: 'إدارة المهام', roles: 'إدارة الأدوار', permissions: 'إدارة الصلاحيات', departments: 'إدارة الأقسام', media: 'مكتبة الوسائط', security: 'إعدادات الأمان', '2fa': 'إعدادات المصادقة الثنائية', password_policy: 'سياسة كلمات المرور', notifications: 'إعدادات الإشعارات', email_templates: 'قوالب البريد الإلكتروني', microsoft: 'تكامل Microsoft', system_logs: 'سجلات النظام', super_admin_system_logs: 'سجلات النظام', super_admin_system_queue: 'قائمة المعالجة', configuration: 'إعدادات النظام' },
      pages: { dashboard: 'لوحة تحكم الإدارة', calendar: 'Calendar', users: 'إدارة المستخدمين', tasks: 'إدارة المهام', roles: 'إدارة الأدوار', permissions: 'إدارة الصلاحيات', departments: 'إدارة الأقسام', media: 'مكتبة الوسائط', security: 'إعدادات الأمان', '2fa': 'إعدادات المصادقة الثنائية', password_policy: 'سياسة كلمات المرور', notifications: 'إعدادات الإشعارات', email_templates: 'قوالب البريد الإلكتروني', microsoft: 'تكامل Microsoft', system_logs: 'سجلات النظام', configuration: 'إعدادات النظام' }
    }
  },
  dashboard: {
    loading: 'جارٍ تحميل لوحة التحكم…',
    loadError: 'تعذر تحميل لوحة التحكم',
    centralizedData: 'عرض مركزي للبيانات',
    assetsPrepared: 'أصول جاهزة للنشر',
    assetsNeedingApproval: 'أصول تحتاج إلى موافقة أو بيانات وصفية',
    activeCrossTeamRequests: 'طلبات نشطة بين الفرق',
    cardLabels: { insights: 'رؤى', overview: 'نظرة عامة', teamwork: 'العمل الجماعي', efficiency: 'الكفاءة', connectivity: 'التواصل', protection: 'الحماية' },
    adminTitles: { dashboard: 'لوحة التحكم', users: 'المستخدمون', tasks: 'المهام', roles: 'الأدوار', permissions: 'الصلاحيات', departments: 'الأقسام' },
    goToPage: 'انتقل مباشرةً إلى {{page}} وتابع العمل.',
    studioMediaDescription: 'انتقل مباشرةً إلى مكتبة وسائط الاستوديو وتابع العمل.',
    studioAdminTitles: { teamTasks: 'مهام الفريق', assignTask: 'إسناد مهمة', reassignTasks: 'إعادة إسناد المهام', mediaLibrary: 'مكتبة الوسائط' }
  },
  oneDrive: {
    microsoftGraph: 'Microsoft Graph', label: 'OneDrive', connection: 'اتصال OneDrive',
    connectedSuccess: 'تم الاتصال بـ OneDrive بنجاح.', connectionFailed: 'فشل الاتصال بـ OneDrive. يرجى المحاولة مرة أخرى.', disconnected: 'تم قطع الاتصال بـ OneDrive.',
    readyToSync: 'متصل وجاهز للمزامنة', notConnected: 'غير متصل حتى الآن', microsoftAccount: 'حساب Microsoft',
    linkedAccount: 'الحساب {{account}} مرتبط بـ {{drive}}.', connectDescription: 'اربط OneDrive من لوحة التحكم ليتمكن الخادم من حفظ التفويض بأمان وبدء مزامنة الملفات.',
    account: 'الحساب', connectedAccount: 'الحساب المتصل', drive: 'محرك الأقراص', adminOnly: 'يمكن لمسؤول النظام فقط ربط OneDrive أو قطع اتصاله من هذا التطبيق.',
    disconnecting: 'جارٍ قطع الاتصال…', disconnect: 'قطع اتصال OneDrive', connecting: 'جارٍ الاتصال…', connect: 'ربط OneDrive'
  },
  resource: {
    loading: 'جارٍ تحميل {{title}}…', dataError: 'خطأ في الوصول أو البيانات', noRecords: 'لا توجد سجلات حتى الآن',
    populateFrom: 'سيتم ملء {{title}} من <technical>{{endpoint}}</technical>.',
    workspaceDescription: 'مساحة العمل الخاصة بهذا الدور معزولة ضمن <technical>{{path}}</technical>، وواجهة إجراءاتها محمية على الخادم وجاهزة لنموذج سير العمل التالي.',
    featureUnavailable: 'الميزة غير متاحة',
    featureUnavailableMessage: 'سير العمل هذا غير مفعّل ضمن نطاق الإنتاج الحالي.'
  },
  fields: {
    value: 'القيمة', id: 'المعرّف', key: 'المفتاح', title: 'العنوان', name: 'الاسم', email: 'البريد الإلكتروني', username: 'اسم المستخدم', firstName: 'الاسم الأول', lastName: 'اسم العائلة', phone: 'الهاتف', status: 'الحالة', priority: 'الأولوية', role: 'الدور', department: 'القسم', departments: 'الأقسام', tasks: 'المهام', media: 'الوسائط', description: 'الوصف', dueDate: 'تاريخ الاستحقاق', deadline: 'الموعد النهائي', createdAt: 'تاريخ الإنشاء', updatedAt: 'تاريخ التحديث', occurredAt: 'وقت الحدث', type: 'النوع', count: 'العدد', label: 'التسمية', project: 'المشروع', folderId: 'معرّف المجلد', clientId: 'معرّف العميل', eventId: 'معرّف الفعالية', clientName: 'العميل', eventName: 'الفعالية', lead: 'المسؤول', location: 'الموقع', date: 'التاريخ', assigneeRole: 'دور المكلّف', assigneeUserId: 'معرّف المكلّف', createdByUserId: 'أنشأه', actorUserId: 'معرّف المنفّذ', assignedClients: 'العملاء المسندون', assignedEvents: 'الفعاليات المسندة', disabled: 'معطّل', category: 'الفئة', tags: 'الوسوم', featured: 'مميز', action: 'الإجراء', resource: 'المورد', detail: 'التفاصيل', version: 'الإصدار', items: 'العناصر', totalAssets: 'إجمالي الأصول'
  },
  statusBadge: { apiConnection: 'اتصال واجهة البرمجة' },
  connectionStatus: { ONLINE: 'متصل', OFFLINE: 'غير متصل', CHECKING: 'جارٍ التحقق…', CONNECTED: 'متصل', DISCONNECTED: 'غير متصل' },
  status: { OPEN: 'مفتوحة', IN_PROGRESS: 'قيد التنفيذ', COMPLETED: 'مكتملة', CLOSED: 'مغلقة', PENDING: 'معلقة', ACTIVE: 'نشطة', INACTIVE: 'غير نشطة', ONLINE: 'متصل', OFFLINE: 'غير متصل' },
  priority: { LOW: 'منخفضة', NORMAL: 'عادية', MEDIUM: 'متوسطة', HIGH: 'عالية', IMPORTANT: 'مهمة', URGENT: 'عاجلة', CRITICAL: 'حرجة' },
  role: { STUDIO: 'الاستوديو', STUDIO_ADMIN: 'مسؤول الاستوديو', MANAGER: 'مدير', ACCOUNT_MANAGER: 'مسؤول حساب', ACCOUNT_MANAGER_ADMIN: 'مدير مسؤولي الحسابات', SUPER_ADMIN: 'مسؤول النظام / تقنية المعلومات' },
  roles: { studio: 'الاستوديو', studio_admin: 'مسؤول الاستوديو', manager: 'مدير', account_manager: 'مسؤول حساب', account_manager_admin: 'مدير مسؤولي الحسابات', super_admin: 'مسؤول النظام / تقنية المعلومات', unknown: 'دور غير معروف' },
  department: { STUDIO: 'الاستوديو', MANAGEMENT: 'الإدارة', ACCOUNT_MANAGEMENT: 'إدارة الحسابات', IT: 'تقنية المعلومات' },
  notifications: { openPanel: 'فتح الإشعارات' }
};
