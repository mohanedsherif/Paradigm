export default {
  common: {
    errorTitle: 'حدث خطأ ما',
    errorMessage: 'واجهت مساحة العمل خطأً غير متوقع. أعد تحميل الصفحة للمحاولة مرة أخرى.',
    retry: 'حاول مرة أخرى'
  },
  studioDashboard: {
    admin: { deadlines: { empty: 'لا توجد مواعيد نهائية خلال الأيام السبعة القادمة.' } },
    requests: {
      loading: 'جارٍ تحميل الطلبات...', loadingWorkspace: 'جارٍ تحميل مساحة عمل الطلب...', backToRequests: 'العودة إلى الطلبات',
      title: 'طلبات مديري الحسابات', subtitle: 'راجع مهام الاستوديو المطلوبة من مديري الحسابات ووزعها وسلّمها.',
      kpi: { new: 'جديد', awaitingAssignment: 'بانتظار التعيين', inProgress: 'قيد التنفيذ', waitingForAccountManager: 'بانتظار مدير الحساب', changesRequested: 'تعديلات مطلوبة', approvedClosed: 'معتمد / مغلق', overdue: 'متأخر' },
      searchPlaceholder: 'ابحث في الطلبات أو العملاء أو الفعاليات', allStatuses: 'كل الحالات', allPriorities: 'كل الأولويات', clearFilters: 'مسح الفلاتر',
      columns: { id: 'المعرف', title: 'العنوان', type: 'النوع', client: 'العميل', event: 'الفعالية', accountManager: 'مدير الحساب', priority: 'الأولوية', deadline: 'الموعد النهائي', progress: 'التقدم', version: 'الإصدار', status: 'الحالة', actions: 'الإجراءات' },
      overdueTag: 'متأخر', tasksComplete: '{{done}} / {{total}} مهام مكتملة', noTasksYet: 'لا توجد مهام بعد', open: 'فتح الطلب', emptyTitle: 'لا توجد طلبات', emptyMessage: 'جرّب تغيير الفلاتر أو انتظر طلباً جديداً من مدير الحساب.',
      overview: { details: 'تفاصيل الطلب', client: 'العميل', event: 'الفعالية', type: 'نوع الطلب', accountManager: 'مدير الحساب', submitted: 'تاريخ الإرسال', deadline: 'الموعد النهائي', status: 'الحالة', version: 'الإصدار', progress: 'التقدم', tasksComplete: 'المهام المكتملة', assignedEmployees: 'الموظفون المعيّنون', noEmployees: 'لا يوجد موظفون معيّنون' },
      brief: { title: 'الملخص', empty: 'لم يتم تقديم ملخص.', references: 'الملفات المرجعية', noReferences: 'لا توجد ملفات مرجعية مرفقة.' },
      tasks: { title: 'مهام الإنتاج', task: 'المهمة', assignee: 'المكلّف', priority: 'الأولوية', deadline: 'الموعد النهائي', status: 'الحالة', empty: 'لم يتم إنشاء مهام إنتاج.', createTitle: 'إنشاء مهمة إنتاج', form: { title: 'عنوان المهمة', assignee: 'تعيين إلى', selectEmployee: 'اختر موظفاً', priority: 'الأولوية', deadline: 'الموعد النهائي', instructions: 'التعليمات', submit: 'إنشاء مهمة' } },
      files: { title: 'الملفات', fromAccountManager: 'من مدير الحساب', none: 'لا توجد ملفات مرفقة.', delivered: 'الملفات المسلّمة', noDeliveries: 'لا توجد ملفات مسلّمة بعد.' },
      versions: { title: 'إصدارات التسليم', version: 'الإصدار', status: 'الحالة', created: 'تاريخ الإنشاء', published: 'تاريخ النشر', actions: 'الإجراءات', send: 'إرسال إلى مدير الحساب', empty: 'لا توجد إصدارات تسليم بعد.', createTitle: 'إنشاء إصدار تسليم', needCompletedTask: 'أكمل مهمة واحدة على الأقل قبل إنشاء إصدار التسليم.', notes: 'ملاحظات التسليم', create: 'إنشاء إصدار' },
      conversation: { shared: 'المحادثة المشتركة', emptyShared: 'لا توجد رسائل مشتركة بعد.', internal: 'ملاحظات الاستوديو الداخلية', emptyInternal: 'لا توجد ملاحظات داخلية بعد.', notePlaceholder: 'اكتب ملاحظة...' },
      activity: { title: 'النشاط', empty: 'لا يوجد نشاط بعد.' }
    }
  },
  accountManager: {
    messages: { studioRequestApproved: 'تم اعتماد تسليم الاستوديو.', studioRequestChangesRequested: 'تم طلب تعديلات من الاستوديو.' },
    studioRequests: {
      versions: 'إصدارات التسليم', versionNumber: 'الإصدار {{number}}', reviewDelivery: 'مراجعة التسليم', reviewDeliveryNotice: 'راجع تسليم الاستوديو قبل اعتماده.', approveConfirm: 'هل تريد اعتماد هذا التسليم وإغلاق الطلب؟', approveAndClose: 'اعتماد وإغلاق', approve: 'اعتماد التسليم', changeInstructions: 'أخبر الاستوديو بما يجب تعديله', requestChanges: 'طلب تعديلات', tabs: { all: 'كل الطلبات', waitingForApproval: 'بانتظار الاعتماد' }
    }
  }
};
