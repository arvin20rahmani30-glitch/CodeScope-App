function normalize(s) { return s.trim().toLowerCase(); }
exports.slugify = function slugify(s) { return normalize(s).replace(/\s+/g, '-'); };
