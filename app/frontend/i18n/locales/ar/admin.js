export default {
  admin: {
    common: {
      superAdminControls: 'عناصر تحكم مسؤول النظام',
      actions: 'الإجراءات',
      actionFailed: 'تعذّر تنفيذ الإجراء',
      cancel: 'إلغاء',
      close: 'إغلاق',
      dismiss: 'إخفاء',
      retry: 'إعادة المحاولة',
      saving: 'جارٍ الحفظ…',
      updatedBy: 'حدّثه: {{name}}',
      updatedByLabel: 'حدّثه',
      notAvailable: '—'
    },
    enums: {
      priorities: { low: 'منخفضة', medium: 'متوسطة', high: 'عالية' },
      statuses: {
        open: 'مفتوحة',
        in_progress: 'قيد التنفيذ',
        completed: 'مكتملة',
        active: 'نشط',
        disabled: 'معطّل'
      },
      roles: {
        studio: 'الاستوديو',
        studio_admin: 'مسؤول الاستوديو',
        manager: 'المدير',
        account_manager: 'مدير الحساب',
        account_manager_admin: 'مسؤول إدارة الحسابات',
        super_admin: 'مسؤول النظام / تقنية المعلومات'
      },
      departments: {
        studio: 'الاستوديو',
        management: 'الإدارة',
        account_management: 'إدارة الحسابات',
        it: 'تقنية المعلومات'
      },
      portals: {
        admin: 'الإدارة',
        studio: 'الاستوديو',
        studio_admin: 'إدارة الاستوديو',
        manager: 'المدير',
        account_manager: 'مدير الحساب',
        account_manager_admin: 'إدارة الحسابات'
      }
    },
    tasks: {
      title: 'إدارة المهام',
      eyebrow: 'سير عمل الإدارة',
      loading: 'جارٍ تحميل إدارة المهام',
      loadError: 'تعذّر تحميل إدارة المهام',
      errors: {
        load: 'تعذّر تحميل إدارة المهام. حاول مرة أخرى.',
        save: 'تعذّر حفظ المهمة. راجع النموذج وحاول مرة أخرى.',
        employeeNotFound: 'تعذّر العثور على الموظف المحدد.',
        employeeDisabled: 'الموظف المحدد معطّل ولا يمكن إسناد المهام إليه.',
        assigneeRequired: 'اختر موظفًا لهذه المهمة.',
        taskNotFound: 'تعذّر العثور على المهمة المحددة.'
      },
      noEmployees: {
        title: 'لا يوجد موظفون متاحون',
        message: 'أنشئ حساب موظف نشط أولًا، ثم يمكنك إسناد المهام من هنا.'
      },
      stats: {
        total: 'إجمالي المهام',
        open: 'مفتوحة',
        inProgress: 'قيد التنفيذ',
        completed: 'مكتملة',
        summary: 'ملخص إدارة المهام'
      },
      form: {
        createEyebrow: 'إنشاء مهمة جديدة',
        editEyebrow: 'تعديل مهمة حالية',
        assignHeading: 'إسناد مهمة إلى موظف',
        updateHeading: 'تحديث المهمة أو إعادة إسنادها',
        cancelEdit: 'إلغاء التعديل',
        title: 'عنوان المهمة',
        assignee: 'إسناد إلى',
        selectEmployee: 'اختر موظفًا',
        employeeOption: '{{name}} ({{role}})',
        priority: 'الأولوية',
        status: 'الحالة',
        dueDate: 'تاريخ الاستحقاق',
        departmentRole: 'القسم / الدور',
        departmentRoleValue: '{{department}} / {{role}}',
        description: 'وصف المهمة',
        descriptionPlaceholder: 'وضّح ما يحتاج الموظف إلى تنفيذه أو تسليمه أو مراجعته.',
        saveTask: 'حفظ المهمة',
        assignTask: 'إسناد المهمة'
      },
      messages: {
        updated: 'تم تحديث المهمة وإعادة إسنادها بنجاح.',
        assigned: 'تم إسناد المهمة بنجاح.'
      },
      list: {
        eyebrow: 'المهام المسندة',
        title: 'جميع مهام الموظفين',
        emptyTitle: 'لم يتم إسناد أي مهام بعد',
        emptyMessage: 'استخدم النموذج أعلاه لإنشاء أول مهمة لموظف.',
        noDescription: 'لم تتم إضافة وصف.',
        unassigned: 'غير مسندة',
        system: 'النظام',
        editReassign: 'تعديل / إعادة إسناد',
        columns: {
          task: 'المهمة',
          employee: 'الموظف',
          department: 'القسم',
          status: 'الحالة',
          priority: 'الأولوية',
          due: 'الاستحقاق',
          createdBy: 'أنشأها',
          actions: 'الإجراءات'
        }
      }
    },
    microsoft: {
      title: 'تكامل Microsoft',
      eyebrow: 'Microsoft Graph',
      loading: 'جارٍ تحميل تكامل Microsoft',
      loadError: 'تعذّر تحميل تكامل Microsoft',
      summary: 'ملخص تكامل Microsoft',
      saved: 'تم حفظ إعدادات Microsoft بنجاح.',
      errors: {
        load: 'تعذّر تحميل إعدادات تكامل Microsoft. حاول مرة أخرى.',
        save: 'تعذّر حفظ إعدادات تكامل Microsoft. تحقق من القيم وحاول مرة أخرى.'
      },
      status: { ready: 'جاهز', needsSetup: 'يحتاج إلى إعداد', saved: 'محفوظ', missing: 'مفقود' },
      checks: {
        oneDrive: 'إعداد OneDrive',
        taskEmail: 'إعداد بريد المهام',
        clientSecret: 'سر العميل المحفوظ'
      },
      guidance: {
        website: 'احفظ قيم Azure من الموقع بدلًا من تعديل ملف متغيرات البيئة.',
        database: 'تُحفظ هذه الإعدادات في قاعدة بيانات التطبيق المحلية ضمن app_settings.',
        email: 'تستخدم إسنادات المهام الجديدة هذا الإعداد لإرسال البريد عبر Microsoft.'
      },
      missingFields: 'حقول الإعداد المفقودة',
      missingFieldNames: {
        clientId: 'معرّف عميل Azure',
        tenantId: 'معرّف مستأجر Azure',
        clientSecret: 'سر العميل',
        redirectUri: 'عنوان URI لإعادة التوجيه',
        graphBaseUrl: 'عنوان Graph الأساسي',
        scopes: 'النطاقات المفوّضة',
        mailSender: 'مرسل البريد'
      },
      form: {
        eyebrow: 'إعدادات تطبيق Azure',
        title: 'إعداد Microsoft Graph من الموقع',
        clientId: 'معرّف عميل Azure',
        tenantId: 'معرّف مستأجر Azure',
        clientSecret: 'سر العميل',
        mailSender: 'مرسل البريد',
        redirectUri: 'عنوان URI لإعادة التوجيه',
        graphBaseUrl: 'عنوان Graph الأساسي',
        scopes: 'النطاقات المفوّضة',
        secretSavedPlaceholder: 'محفوظ. أدخل قيمة جديدة فقط لاستبداله.',
        secretPlaceholder: 'الصق سر عميل Azure',
        save: 'حفظ إعدادات Microsoft'
      }
    },
    permissionCatalog: {
      modules: {
        media: 'الوسائط', tasks: 'المهام', users: 'المستخدمون', roles: 'الأدوار', permissions: 'الصلاحيات',
        departments: 'الأقسام', clients: 'العملاء', events: 'الفعاليات', studies: 'الدراسات',
        requests: 'الطلبات', reports: 'التقارير', logs: 'السجلات', security: 'الأمان',
        integrations: 'عمليات التكامل', notifications: 'الإشعارات', emailTemplates: 'قوالب البريد',
        approvals: 'الموافقات', photoUpdates: 'تحديثات الصور', accountManagement: 'إدارة الحسابات',
        comments: 'التعليقات', notes: 'الملاحظات', system: 'النظام', systemSettings: 'إعدادات النظام', other: 'أخرى'
      },
      descriptions: {
        media: {
          upload: 'رفع الملفات المصدر إلى مساحة عمل الاستوديو.',
          upload_photographer: 'رفع الأصول التي سلّمها المصور للحسابات المسندة.',
          view_studio: 'استعراض عناصر الوسائط المملوكة للاستوديو.',
          view_assigned: 'استعراض الوسائط المرتبطة بالعملاء والفعاليات المسندة.',
          view_all_departments: 'استعراض الوسائط في مساحات عمل جميع الأقسام.',
          edit: 'تعديل بيانات أصول الاستوديو الوصفية وتنظيمها.',
          prepare_pr: 'إعداد حزم وسائط منسقة للنشر أو المراجعة.',
          publish_to_account_manager: 'إتاحة الوسائط المعتمدة لمديري الحسابات.',
          review_ready: 'مراجعة دفعات الوسائط الجاهزة للاعتماد.'
        },
        tasks: {
          create: 'إنشاء مهام تشغيلية جديدة.', view_all: 'عرض قوائم المهام في المؤسسة.',
          view_assigned: 'عرض المهام المسندة إلى المستخدم أو الدور الحالي.', view_studio_team: 'عرض لوحة مهام فريق الاستوديو.',
          view_account_team: 'عرض لوحة مهام فريق إدارة الحسابات.', assign_any_department: 'إسناد العمل إلى قائمة أي قسم.',
          assign_studio: 'إسناد المهام إلى فريق الاستوديو تحديدًا.', assign_account_manager: 'إسناد المهام إلى مستخدمي إدارة الحسابات.',
          assign_photographer: 'إسناد العمل إلى المصورين.', reassign_studio: 'إعادة إسناد مهام الاستوديو الحالية.',
          update_status: 'تغيير تقدم المهمة وحالة اكتمالها.'
        },
        users: { create: 'إنشاء حسابات مستخدمين جديدة.', edit: 'تعديل بيانات حساب المستخدم ووصوله.', delete: 'حذف حسابات المستخدمين من النظام.' },
        roles: { manage: 'إنشاء الأدوار وتعديلها ونسخها وحذفها.' },
        permissions: { manage: 'مراجعة إسنادات الصلاحيات وتغييرها.' },
        departments: { manage: 'إدارة الأقسام وبيانات الملكية.' },
        clients: { view_assigned: 'عرض سجلات العملاء المسندة.' },
        events: { view_assigned: 'عرض سجلات الفعاليات المسندة.' },
        studies: { view: 'فتح سجلات الدراسات والمشروعات.', comment: 'التعليق على سجلات الدراسات والمشروعات.' },
        requests: { create_studio: 'إرسال طلبات عمل إلى الاستوديو.' },
        reports: { view: 'عرض تقارير الإدارة.' },
        logs: {
          view_all: 'عرض سجلات التدقيق والنظام في المؤسسة.', view_studio: 'عرض نشاط تدقيق الاستوديو.',
          view_high_level: 'عرض السجلات التنفيذية والتشغيلية عالية المستوى.', view_account_management: 'عرض نشاط تدقيق إدارة الحسابات.'
        },
        security: { manage: 'إدارة سياسات المصادقة والأمان.' },
        integrations: { manage: 'إعداد عمليات تكامل الجهات الخارجية وأسرارها.' },
        notifications: { manage: 'إدارة إعدادات الإشعارات وقواعد التسليم.' },
        email_templates: { manage: 'إدارة قوالب البريد الصادر.' },
        system: { configure: 'تغيير إعدادات التطبيق العامة.' },
        approvals: { view_history: 'مراجعة سجل قرارات الموافقة.' },
        photo_updates: {
          request: 'طلب تحديثات للوسائط أو الصور.', approve: 'الموافقة على طلبات تحديث الوسائط أو الصور.', reject: 'رفض طلبات تحديث الوسائط أو الصور.'
        },
        account_manager_credentials: { disable_if_allowed: 'تعطيل بيانات اعتماد مدير الحساب عندما تسمح السياسة.' },
        comments: { create: 'إنشاء تعليقات بين الفرق.' },
        notes: { create_internal: 'إنشاء ملاحظات داخلية غير ظاهرة للعملاء.' },
        wildcard: 'وصول غير مقيّد إلى جميع الصلاحيات الحالية والمستقبلية.',
        fallback: 'تتيح الوصول من خلال هذه الصلاحية.'
      }
    },
    permissions: {
      title: 'إدارة الصلاحيات',
      eyebrow: 'عناصر تحكم مسؤول النظام',
      description: 'راجع كل قاعدة صلاحية، واعرف الأدوار التي تحصل عليها مباشرةً أو بالوراثة، وعدّل الوصول المباشر دون مغادرة البوابة.',
      stats: {
        summary: 'ملخص إدارة الصلاحيات', rules: 'قواعد الصلاحيات', modules: 'الوحدات',
        fullAccessRoles: 'أدوار بوصول كامل', unassigned: 'قواعد غير مسندة', critical: 'قواعد حرجة'
      },
      filters: {
        search: 'البحث في الصلاحيات', searchPlaceholder: 'ابحث بالمفتاح أو الوصف أو الوحدة', module: 'الوحدة',
        coverage: 'التغطية', sensitivity: 'الحساسية', roleScope: 'نطاق الدور',
        allModules: 'كل الوحدات', allCoverage: 'كل التغطيات', assigned: 'مسندة', unassigned: 'غير مسندة', inheritedOnly: 'موروثة فقط',
        allSensitivities: 'كل مستويات الحساسية', critical: 'حرجة', elevated: 'مرتفعة', standard: 'قياسية',
        allRoles: 'كل الأدوار', systemRoles: 'أدوار النظام', customRoles: 'أدوار مخصصة'
      },
      sensitivity: { critical: 'حرجة', elevated: 'مرتفعة', standard: 'قياسية' },
      coverage: { noRoles: 'لا توجد أدوار مسندة' },
      roleCount_zero: 'لا توجد أدوار',
      roleCount_one: 'دور واحد',
      roleCount_two: 'دوران',
      roleCount_few: '{{formattedCount}} أدوار',
      roleCount_many: '{{formattedCount}} دورًا',
      roleCount_other: '{{formattedCount}} دور',
      selection: {
        title: 'اختر صلاحية لإسنادها', message: 'اختر أي صف أدناه لمراجعة أدواره وتغيير الوصول المباشر.', clear: 'مسح التحديد'
      },
      table: {
        loadError: 'تعذّر تحميل قائمة الصلاحيات', loadErrorMessage: 'تعذّر تحميل قائمة الصلاحيات. حاول مرة أخرى.',
        emptyTitle: 'لم يتم العثور على صلاحيات', emptyMessage: 'جرّب مسح عوامل التصفية أو إضافة إسنادات صلاحيات إلى دور.',
        permission: 'الصلاحية', module: 'الوحدة', description: 'الوصف', sensitivity: 'الحساسية',
        coverage: 'تغطية الأدوار', actions: 'الإجراءات', assignRoles: 'إسناد الأدوار'
      },
      editor: {
        eyebrow: 'إدارة الوصول إلى الصلاحية', close: 'إغلاق محرر الصلاحية',
        currentAccess_zero: 'لا يوجد دور لديه وصول حاليًا', currentAccess_one: 'دور واحد لديه وصول حاليًا',
        currentAccess_two: 'دوران لديهما وصول حاليًا', currentAccess_few: '{{formattedCount}} أدوار لديها وصول حاليًا',
        currentAccess_many: '{{formattedCount}} دورًا لديها وصول حاليًا', currentAccess_other: '{{formattedCount}} دور لديه وصول حاليًا',
        full: 'وصول كامل', inherited: 'موروثة', direct: 'مباشرة', none: 'غير مسندة',
        securityTitle: 'ملاحظة أمنية',
        securityMessage: 'الصلاحيات الموروثة والوصول الشامل مقفلان هنا لأن سلسلة الدور الأب أو سياسات الوصول الكامل تتحكم فيهما.',
        save: 'حفظ الوصول'
      },
      security: {
        lastReviewed: 'آخر مراجعة: {{date}}', inheritedLocked: 'الوصول الموروث مقفل في هذا العرض',
        wildcardBypass: 'تتجاوز أدوار الوصول الشامل مفاتيح التبديل الفردية تلقائيًا'
      },
      errors: { load: 'تعذّر تحميل بيانات الصلاحيات. حاول مرة أخرى.', save: 'تعذّر حفظ الوصول إلى الصلاحية. حاول مرة أخرى.' }
    },
    roles: {
      title: 'إدارة الأدوار', eyebrow: 'عناصر تحكم مسؤول النظام',
      description: 'راجع أدوار النظام ودقّق تغطية الصلاحيات وأنشئ ملفات وصول مخصصة لمسارات العمل الجديدة.',
      create: 'إنشاء دور', copySuffix: 'نسخة من {{name}}',
      stats: {
        summary: 'ملخص إدارة الأدوار', total: 'إجمالي الأدوار', system: 'أدوار النظام', custom: 'الأدوار المخصصة',
        permissions: 'إجمالي الصلاحيات', portals: 'البوابات النشطة'
      },
      filters: {
        search: 'البحث في الأدوار', searchPlaceholder: 'ابحث باسم الدور أو مفتاحه أو بوابته', portal: 'البوابة', type: 'النوع',
        status: 'الحالة', module: 'وحدة الصلاحية', allPortals: 'كل البوابات', allRoles: 'كل الأدوار',
        systemRoles: 'أدوار النظام', customRoles: 'أدوار مخصصة', allStatuses: 'كل الحالات', allModules: 'كل الوحدات'
      },
      table: {
        loadError: 'تعذّر تحميل الأدوار', loadErrorMessage: 'تعذّر تحميل الأدوار. حاول مرة أخرى.',
        emptyTitle: 'لم يتم العثور على أدوار', emptyMessage: 'جرّب مسح عوامل التصفية أو إنشاء دور مخصص لمسار عمل جديد.',
        roleName: 'اسم الدور', roleKey: 'مفتاح الدور', portal: 'البوابة', dashboardPath: 'مسار لوحة التحكم',
        permissionCount: 'عدد الصلاحيات', systemRole: 'دور نظام', status: 'الحالة', actions: 'الإجراءات',
        fullAccess: 'وصول كامل', permissionCount_zero: 'لا توجد صلاحيات', permissionCount_one: 'صلاحية واحدة',
        permissionCount_two: 'صلاحيتان', permissionCount_few: '{{formattedCount}} صلاحيات', permissionCount_many: '{{formattedCount}} صلاحية',
        permissionCount_other: '{{formattedCount}} صلاحية', coreRole: 'دور أساسي', no: 'لا'
      },
      actions: {
        view: 'عرض', edit: 'تعديل', duplicate: 'نسخ', permissions: 'الصلاحيات', copyKey: 'نسخ المفتاح',
        protectedTitle: 'أدوار النظام محمية', deleteTitle: 'حذف الدور', locked: 'مقفل', delete: 'حذف'
      },
      drawer: {
        details: 'تفاصيل الدور', managePermissions: 'إدارة الصلاحيات', close: 'إغلاق تفاصيل الدور', roleKey: 'مفتاح الدور',
        portal: 'البوابة', dashboardPath: 'مسار لوحة التحكم', lastUpdated: 'آخر تحديث', updatedBy: 'حدّثه',
        securityTitle: 'ملاحظة أمنية', securityMessage: 'قد تؤثر تغييرات الصلاحيات في وصول المستخدم فورًا. يمكن لمسؤول النظام تعديل الأدوار الأساسية، لكن لا يمكنه حذفها.'
      },
      form: {
        edit: 'تعديل الدور', create: 'إنشاء دور', newRole: 'دور جديد', close: 'إغلاق نموذج الدور', roleName: 'اسم الدور',
        roleKey: 'مفتاح الدور', portal: 'البوابة', dashboardPath: 'مسار لوحة التحكم', status: 'الحالة', systemRole: 'دور نظام',
        checklist: 'قائمة الصلاحيات', save: 'حفظ الدور'
      },
      security: {
        lastUpdated: 'آخر تحديث: {{date}}', coreProtected: 'لا يمكن حذف الأدوار الأساسية',
        immediate: 'قد تؤثر تغييرات الصلاحيات في الوصول فورًا'
      },
      errors: {
        load: 'تعذّر تحميل الأدوار. حاول مرة أخرى.', save: 'تعذّر حفظ الدور. راجع النموذج وحاول مرة أخرى.',
        delete: 'تعذّر حذف الدور. حاول مرة أخرى.', keyRequired: 'مفتاح الدور مطلوب.',
        keyInvalid: 'يمكن أن يحتوي مفتاح الدور على أحرف إنجليزية صغيرة وأرقام وشرطات سفلية فقط.', keyExists: 'مفتاح الدور هذا موجود بالفعل.',
        notFound: 'تعذّر العثور على الدور المخصص.', protected: 'أدوار النظام محمية ولا يمكن حذفها.'
      }
    },
    users: {
      title: 'إدارة المستخدمين', eyebrow: 'عناصر تحكم مسؤول النظام',
      description: 'أنشئ حسابات العملاء والأقسام وتقنية المعلومات مع وصول إلى البوابات حسب الدور.', create: 'إنشاء حساب',
      stats: {
        summary: 'ملخص حسابات المستخدمين', total: 'إجمالي الحسابات', active: 'المستخدمون النشطون', disabled: 'المستخدمون المعطّلون',
        superAdmins: 'مسؤولو النظام', clientScoped: 'مقيدة بالعملاء'
      },
      filters: {
        search: 'البحث في الحسابات', searchPlaceholder: 'ابحث بالاسم أو البريد أو اسم المستخدم أو الدور', role: 'الدور',
        department: 'القسم', status: 'الحالة', allRoles: 'كل الأدوار', allDepartments: 'كل الأقسام', allStatuses: 'كل الحالات'
      },
      table: {
        loadError: 'تعذّر تحميل الحسابات', loadErrorMessage: 'تعذّر تحميل الحسابات. حاول مرة أخرى.',
        emptyTitle: 'لم يتم العثور على حسابات', emptyMessage: 'جرّب مسح عوامل التصفية أو إنشاء حساب عميل أو فريق جديد.',
        user: 'المستخدم', email: 'البريد الإلكتروني', role: 'الدور', department: 'القسم', clientAccess: 'وصول العملاء',
        status: 'الحالة', created: 'تاريخ الإنشاء', actions: 'الإجراءات', access: '{{clients}} / {{events}}',
        clients_zero: 'لا عملاء', clients_one: 'عميل واحد', clients_two: 'عميلان', clients_few: '{{formattedCount}} عملاء', clients_many: '{{formattedCount}} عميلًا', clients_other: '{{formattedCount}} عميل',
        events_zero: 'لا فعاليات', events_one: 'فعالية واحدة', events_two: 'فعاليتان', events_few: '{{formattedCount}} فعاليات', events_many: '{{formattedCount}} فعالية', events_other: '{{formattedCount}} فعالية'
      },
      actions: { edit: 'تعديل', enable: 'تفعيل', disable: 'تعطيل', protected: 'محمي', delete: 'حذف' },
      form: {
        edit: 'تعديل الحساب', create: 'إنشاء حساب', newAccount: 'حساب عميل أو فريق جديد', close: 'إغلاق نموذج الحساب',
        firstName: 'الاسم الأول', lastName: 'اسم العائلة', email: 'البريد الإلكتروني', username: 'اسم المستخدم', newPassword: 'كلمة مرور جديدة',
        temporaryPassword: 'كلمة مرور مؤقتة', keepPasswordPlaceholder: 'اترك الحقل فارغًا للاحتفاظ بكلمة المرور الحالية', role: 'الدور',
        department: 'القسم', initials: 'الأحرف الأولى', disabled: 'الحساب معطّل', clientAccess: 'الوصول إلى العملاء', eventAccess: 'الوصول إلى الفعاليات',
        profileImage: 'صورة الملف الشخصي', removeImage: 'إزالة الصورة', imageHint: 'PNG أو JPG أو WEBP أو GIF بحجم أقل من 1 ميغابايت.',
        noClients: 'خيارات العملاء غير متاحة. يمكنك حفظ الحساب دون تقييده بعملاء.',
        noEvents: 'خيارات الفعاليات غير متاحة. يمكنك حفظ الحساب دون تقييده بفعاليات.',
        securityTitle: 'ملاحظة أمنية', securityMessage: 'يمكن للحسابات المنشأة تسجيل الدخول فورًا. عطّل الحساب لمنع دخوله دون حذف سجل التدقيق.',
        save: 'حفظ الحساب', createAction: 'إنشاء الحساب'
      },
      security: {
        createdByAdmin: 'ينشئ مسؤول النظام جميع الحسابات', disabledCannotLogin: 'لا يمكن للمستخدمين المعطّلين تسجيل الدخول',
        passwordsHidden: 'لا تظهر كلمات المرور في الجداول', lastAdminProtected: 'آخر مسؤول نظام محمي'
      },
      errors: {
        load: 'تعذّر تحميل الحسابات. حاول مرة أخرى.', save: 'تعذّر حفظ الحساب. راجع النموذج وحاول مرة أخرى.',
        update: 'تعذّر تغيير حالة الحساب. حاول مرة أخرى.', delete: 'تعذّر حذف الحساب. حاول مرة أخرى.',
        emailRequired: 'البريد الإلكتروني مطلوب.', duplicateEmail: 'يوجد حساب بهذا البريد الإلكتروني بالفعل.',
        duplicateUsername: 'يوجد حساب باسم المستخدم هذا بالفعل.', notFound: 'تعذّر العثور على المستخدم.',
        lastAdminDisable: 'لا يمكن تعطيل آخر مسؤول نظام نشط.', lastAdminDelete: 'لا يمكن حذف آخر مسؤول نظام نشط.'
      }
    },
    security: {
      common: { saved: 'تم الحفظ بنجاح.', requiredRoles: 'الأدوار المطلوبة' },
      twoFactor: {
        title: 'إعدادات التحقق بخطوتين',
        eyebrow: 'التحقق عبر البريد الإلكتروني',
        loading: 'جارٍ تحميل إعدادات التحقق بخطوتين',
        loadErrorTitle: 'تعذّر تحميل إعدادات التحقق بخطوتين',
        strip: { emailDelivery: 'إرسال رمز عبر البريد الإلكتروني', sender: 'مرسل Microsoft Graph', roleEnforcement: 'تطبيق حسب الدور' },
        requireLabel: 'طلب التحقق بخطوتين',
        issuerName: 'اسم الجهة المصدرة',
        codeExpiry: 'مدة صلاحية الرمز بالدقائق',
        save: 'حفظ إعدادات التحقق بخطوتين'
      },
      passwordPolicy: {
        title: 'سياسة كلمة المرور',
        eyebrow: 'أمان الحساب',
        loading: 'جارٍ تحميل سياسة كلمة المرور',
        minLength: 'الحد الأدنى للطول',
        tempExpiry: 'أيام صلاحية كلمة المرور المؤقتة',
        historyCount: 'عدد كلمات المرور السابقة المحفوظة',
        requireUppercase: 'طلب حرف كبير',
        requireLowercase: 'طلب حرف صغير',
        requireNumber: 'طلب رقم',
        requireSymbol: 'طلب رمز خاص',
        preventEmailParts: 'منع استخدام اسم المستخدم من البريد الإلكتروني ضمن كلمة المرور',
        save: 'حفظ سياسة كلمة المرور'
      },
      notifications: {
        title: 'إعدادات الإشعارات',
        eyebrow: 'قواعد التسليم',
        loading: 'جارٍ تحميل إعدادات الإشعارات',
        fields: {
          inAppEnabled: 'تفعيل الإشعارات داخل التطبيق',
          emailEnabled: 'تفعيل إشعارات البريد الإلكتروني',
          taskAssignments: 'إسنادات المهام',
          announcements: 'الإعلانات',
          securityAlerts: 'تنبيهات الأمان',
          dailyDigest: 'الملخص اليومي'
        },
        digestHour: 'ساعة إرسال الملخص',
        save: 'حفظ إعدادات الإشعارات'
      },
      emailTemplates: {
        title: 'قوالب البريد الإلكتروني',
        eyebrow: 'بريد Microsoft',
        loading: 'جارٍ تحميل قوالب البريد الإلكتروني',
        emptyTitle: 'لا توجد قوالب بريد إلكتروني',
        emptyMessage: 'أنشئ قالبًا من الإعدادات الافتراضية للخادم أولًا.',
        template: 'القالب',
        name: 'الاسم',
        subject: 'الموضوع',
        testRecipient: 'مستلم الاختبار',
        testRecipientPlaceholder: 'اترك الحقل فارغًا للإرسال إلى نفسك',
        htmlBody: 'محتوى HTML',
        textBody: 'المحتوى النصي',
        variables: 'المتغيرات',
        save: 'حفظ القالب',
        saving: 'جارٍ الحفظ...',
        sendTest: 'إرسال بريد اختباري',
        sending: 'جارٍ الإرسال...',
        saved: 'تم حفظ القالب.',
        testQueued: 'تمت جدولة البريد الاختباري.'
      }
    },
    logs: {
      eyebrow: 'مسؤول النظام / تقنية المعلومات',
      title: 'سجلات النظام',
      description: 'بيانات تشغيلية بتوقيت UTC. التفاصيل التقنية الحساسة مقتصرة على مسؤول النظام / تقنية المعلومات.',
      metrics: {
        errorsToday: 'أخطاء اليوم',
        warningsToday: 'تحذيرات اليوم',
        criticalErrors: 'أخطاء حرجة',
        failedIntegrations: 'عمليات تكامل فاشلة',
        failedBackgroundJobs: 'مهام خلفية فاشلة'
      },
      security: {
        heading: 'مشكلات المصادقة والأمان الأخيرة',
        entry: '{{action}} · {{timestamp}}',
        none: 'لا توجد مشكلات حديثة.'
      },
      filters: {
        search: 'البحث في السجلات',
        searchPlaceholder: 'ابحث بالمعرّف أو الطلب أو المهمة أو المستخدم أو الحدث أو الرسالة',
        fromDate: 'من تاريخ (UTC)',
        toDate: 'إلى تاريخ (UTC)',
        level: 'المستوى',
        allLevels: 'كل المستويات',
        service: 'الخدمة',
        allServices: 'كل الخدمات',
        category: 'الفئة',
        allCategories: 'كل الفئات',
        integration: 'التكامل',
        allIntegrations: 'كل عمليات التكامل',
        user: 'المستخدم',
        eventId: 'معرّف الحدث',
        jobId: 'معرّف المهمة',
        requestId: 'معرّف الطلب',
        statusCode: 'حالة HTTP',
        reset: 'إعادة التعيين',
        exportJson: 'تصدير JSON للنتائج المصفاة'
      },
      loading: 'جارٍ تحميل سجلات النظام المقسّمة إلى صفحات',
      loadErrorTitle: 'تعذّر تحميل السجلات',
      emptyTitle: 'لا توجد سجلات مطابقة',
      emptyMessage: 'جرّب توسيع النطاق الزمني أو إزالة أحد عوامل التصفية.',
      table: {
        timestamp: 'الوقت', level: 'المستوى', service: 'الخدمة', category: 'الفئة', action: 'الإجراء',
        user: 'المستخدم', event: 'الحدث', message: 'الرسالة', requestId: 'معرّف الطلب', status: 'الحالة'
      },
      userSystem: 'النظام',
      pagination: {
        summary: '{{total}} سجل مطابق · صفحة {{page}} من {{totalPages}}',
        previous: 'السابق',
        next: 'التالي'
      },
      details: {
        ariaLabel: 'تفاصيل سجل النظام',
        loading: 'جارٍ تحميل التفاصيل الحساسة',
        heading: '{{level}} · {{logId}}',
        timestamp: 'الوقت', category: 'الفئة', service: 'الخدمة', action: 'الإجراء',
        user: 'المستخدم',
        userWithRole: '{{user}} ({{role}})',
        event: 'الحدث', task: 'المهمة', job: 'المهمة الخلفية',
        requestCorrelation: 'الطلب / الارتباط',
        requestCorrelationValue: '{{requestId}} / {{correlationId}}',
        http: 'HTTP',
        worker: 'العامل', integration: 'التكامل', environment: 'البيئة', message: 'الرسالة',
        sanitizedError: 'خطأ منقّى',
        stackTraceTitle: 'تتبع الخطأ المنقّى',
        metadataTitle: 'البيانات الوصفية'
      }
    },
    queue: {
      eyebrow: 'مسؤول النظام / تقنية المعلومات',
      title: 'قائمة المعالجة المركزية',
      description: 'حالة معالجة المهام الخلفية عبر المنصات. الأوقات معروضة بتوقيت UTC.',
      metrics: {
        processingNow: 'قيد المعالجة الآن',
        queued: 'في الانتظار',
        completedToday: 'مكتملة اليوم',
        failedToday: 'فاشلة اليوم',
        retrying: 'قيد إعادة المحاولة',
        avgProcessing: 'متوسط المعالجة',
        activeWorkers: 'العمال النشطون',
        unhealthyWorkers: 'العمال غير السليمين'
      },
      workers: {
        heading: 'حالة العمال',
        none: 'لم يتم استلام أي نبضة حياة من العمال.',
        summary: '{{workerName}} · {{currentJobs}} نشطة · {{completedJobs}} مكتملة · {{failedJobs}} فاشلة · آخر نبضة حياة {{heartbeat}}'
      },
      filters: {
        searchPlaceholder: 'ابحث بالمهمة أو الحدث أو المستخدم أو الملف أو معرّف الارتباط',
        allStatuses: 'كل الحالات',
        allQueues: 'كل القوائم',
        jobType: 'نوع المهمة',
        createdDate: 'تاريخ الإنشاء',
        eventId: 'معرّف الحدث',
        userId: 'معرّف المستخدم',
        worker: 'العامل',
        failedOnly: 'الفاشلة فقط',
        retryingOnly: 'قيد إعادة المحاولة فقط',
        reset: 'إعادة التعيين'
      },
      loading: 'جارٍ تحميل قائمة المعالجة المقسّمة إلى صفحات',
      loadErrorTitle: 'تعذّر تحميل قائمة المعالجة',
      emptyTitle: 'لا توجد مهام مطابقة',
      emptyMessage: 'لا توجد مهام في القائمة تطابق عوامل التصفية هذه.',
      table: {
        jobId: 'معرّف المهمة', jobType: 'نوع المهمة', queue: 'القائمة', relatedEvent: 'الحدث المرتبط',
        requestedBy: 'طلبها', status: 'الحالة', progress: 'التقدم', worker: 'العامل',
        attempts: 'المحاولات', created: 'تاريخ الإنشاء', duration: 'المدة', actions: 'الإجراءات'
      },
      requestedBySystem: 'النظام',
      statusStuck: '{{status}} · متوقفة',
      retry: 'إعادة المحاولة',
      cancel: 'إلغاء',
      confirmRetry: 'تأكيد: إعادة محاولة هذه المهمة الفاشلة؟',
      confirmCancel: 'تأكيد: إلغاء هذه المهمة المنتظرة؟',
      pagination: {
        summary: '{{total}} مهمة · صفحة {{page}} من {{totalPages}}',
        loadingMore: 'جارٍ تحميل القائمة…',
        previous: 'السابق',
        next: 'التالي',
        loadingEllipsis: 'جارٍ التحميل…'
      },
      details: {
        loading: 'جارٍ تحميل تفاصيل المهمة',
        status: 'الحالة', queue: 'القائمة', type: 'النوع', created: 'تاريخ الإنشاء', scheduled: 'مجدولة',
        started: 'بدأت', completed: 'اكتملت',
        worker: 'العامل',
        workerValue: '{{workerName}} / {{workerId}}',
        progress: 'التقدم',
        progressValue: '{{progress}}%',
        attempts: 'المحاولات',
        attemptsValue: '{{attempts}}/{{maxAttempts}}',
        nextRetry: 'إعادة المحاولة التالية', correlationId: 'معرّف الارتباط', sanitizedError: 'خطأ منقّى',
        lifecycleTitle: 'دورة الحياة',
        relatedLogsTitle: 'سجلات النظام المرتبطة',
        openFilteredLogs: 'فتح سجلات النظام المصفاة',
        noRelatedLogs: 'لا توجد سجلات نظام مرتبطة.',
        metadataTitle: 'البيانات الوصفية'
      }
    }
  }
};
