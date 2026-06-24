const CATEGORY_RULES = [
  { type: 'uninstall_tool', patterns: [/\b(uninstall|remove)\b/], riskLevel: 'medium', requiresApproval: true },
  { type: 'install_tool', patterns: [/\b(install|setup)\b/], riskLevel: 'medium', requiresApproval: true },
  { type: 'service_management', patterns: [/\b(start|stop|restart|status)\b/, /\b(service|daemon|server)\b/], riskLevel: 'medium', requiresApproval: true },
  { type: 'create_project', patterns: [/\bcreate\b/, /\b(project|app|workspace)\b/], riskLevel: 'medium', requiresApproval: true },
  { type: 'create_directory', patterns: [/\bcreate\b/, /\b(directory|folder)\b/], riskLevel: 'low', requiresApproval: true },
  { type: 'create_file', patterns: [/\bcreate\b/, /\bfile\b/], riskLevel: 'low', requiresApproval: true },
  { type: 'environment_setup', patterns: [/\bvenv\b|\bvirtual environment\b|\benvironment\b/], riskLevel: 'medium', requiresApproval: true },
  { type: 'diagnostics', patterns: [/\b(check|version|diagnostic|info|disk|memory|status)\b/], riskLevel: 'low', requiresApproval: true },
  { type: 'package_management', patterns: [/\b(update|upgrade|package|dependency)\b/], riskLevel: 'medium', requiresApproval: true },
];

function determinePermissions(type) {
  switch (type) {
    case 'install_tool':
    case 'uninstall_tool':
    case 'package_management':
      return ['package_manager', 'filesystem'];
    case 'service_management':
      return ['service_control', 'package_manager'];
    case 'create_project':
    case 'create_directory':
    case 'create_file':
    case 'environment_setup':
      return ['filesystem'];
    case 'diagnostics':
      return ['read_only'];
    default:
      return ['shell'];
  }
}

function classifyIntent(prompt = '') {
  const normalizedPrompt = String(prompt).trim().toLowerCase();
  const matched = CATEGORY_RULES.find((rule) => rule.patterns.every((pattern) => pattern.test(normalizedPrompt)));
  const type = matched?.type || 'custom_shell_operation';
  const riskLevel = matched?.riskLevel || 'high';
  const requiresApproval = matched?.requiresApproval ?? true;

  return {
    type,
    normalizedPrompt,
    riskLevel,
    requiresApproval,
    permissions: determinePermissions(type),
    deterministicPreferred: type !== 'custom_shell_operation',
    requiresAI: type === 'custom_shell_operation',
  };
}

module.exports = {
  classifyIntent,
};
