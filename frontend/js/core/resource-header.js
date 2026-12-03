'use strict';

{
  const storage = {
    'Disk / Block SSD (TB)': ['Block Storage', 'SSD'],
    'Disk / Block HDD (TB)': ['Block Storage', 'HDD'],
    'Disk / File Storage SSD (TB)': ['File Storage', 'SSD'],
    'Disk / File Storage HDD (TB)': ['File Storage', 'HDD'],
    'Disk / Object (TB)': ['Object Storage']
  };
  function resourceHeader(groups) {
    const depth = groups.some(group => group.columns.some(name => Object.hasOwn(storage, name))) ? 4 : 2;
    const rows = Array.from({ length: depth }, () => []);
    let offset = 0;
    function append(paths, level, start, group) {
      for (let i = 0; i < paths.length;) {
        const { name, path } = paths[i];
        let end = i + 1;
        const leaf = level === path.length - 1;
        if (!leaf) {
          while (end < paths.length && paths[end].path.length > level + 1 && paths[end].path[level] === path[level]) end++;
          append(paths.slice(i, end), level + 1, start + i, group);
        }
        rows[level].push({ group, name: leaf ? name : null, label: path[level], column: start + i,
          colSpan: end - i, rowSpan: leaf ? depth - level : 1 });
        i = end;
      }
    }
    for (const group of groups) {
      if (!group.columns.length) continue;
      append(group.columns.map(name => ({
        name, path: [group.label, ...(Object.hasOwn(storage, name) ? ['Disk (TB)', ...storage[name]] : [name])]
      })), 0, offset, group);
      offset += group.columns.length;
    }
    return { depth, rows };
  }

  if (typeof module === 'object') module.exports = resourceHeader;
  else window.C12ResourceHeader = resourceHeader;
}
