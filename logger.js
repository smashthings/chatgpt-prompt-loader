const Logger = {
  error(title, error, context = {}) {
    console.groupCollapsed(
      `%c❌ ${title}`,
      "color: #ff4d4f; font-weight: bold;"
    );

    console.log("%cMessage:", "font-weight: bold;", error?.message || error);
    
    if (error?.stack) {
      console.log("%cStack:", "font-weight: bold;");
      console.log(error.stack);
    }

    if (Object.keys(context).length) {
      console.log("%cContext:", "font-weight: bold;", context);
    }

    console.groupEnd();
  },

  warn(title, data = {}) {
    console.groupCollapsed(
      `%c⚠️ ${title}`,
      "color: #faad14; font-weight: bold;"
    );
    console.log(data);
    console.groupEnd();
  },

  info(title, data = {}) {
    console.groupCollapsed(
      `%cℹ️ ${title}`,
      "color: #1890ff; font-weight: bold;"
    );
    console.log(data);
    console.groupEnd();
  },

  success(title, data = {}) {
    console.groupCollapsed(
      `%c✅ ${title}`,
      "color: #52c41a; font-weight: bold;"
    );
    console.log(data);
    console.groupEnd();
  }
};
