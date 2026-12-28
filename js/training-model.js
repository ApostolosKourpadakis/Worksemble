/* Worksemble training content model: Template/Training -> Modules -> Blocks.
 * Classic IIFE attached to window.Worksemble (loaded before the modules in main.js).
 * Legacy documents that only have a flat `blocks` list are normalized into a
 * single module, so old templates and trainings keep working unchanged. */
window.Worksemble = window.Worksemble || {};

window.Worksemble.TrainingModel = (() => {
  const moduleTitle = n => (window.Worksemble.moduleTitle ? window.Worksemble.moduleTitle(n) : `Module ${n}`);

  /**
   * Returns an ordered module list for any template/training-like object.
   * Each module: { id, title, description, category, order, blocks[] }.
   */
  function normalizeModules(entity) {
    const source = entity || {};
    if (Array.isArray(source.modules) && source.modules.length) {
      return source.modules
        .map((m, i) => ({
          id: m.id || `mod_${i + 1}`,
          title: m.title || moduleTitle(i + 1),
          description: m.description || '',
          category: m.category || source.category || 'Onboarding',
          order: typeof m.order === 'number' ? m.order : i,
          blocks: Array.isArray(m.blocks) ? m.blocks : []
        }))
        .sort((a, b) => a.order - b.order);
    }
    const blocks = Array.isArray(source.blocks) ? source.blocks : [];
    return [{
      id: 'mod_1',
      title: moduleTitle(1),
      description: source.description || '',
      category: source.category || 'Onboarding',
      order: 0,
      blocks
    }];
  }

  function flattenModules(modules) {
    return (Array.isArray(modules) ? modules : [])
      .flatMap(m => (m && Array.isArray(m.blocks) ? m.blocks : []));
  }

  return { normalizeModules, flattenModules };
})();
