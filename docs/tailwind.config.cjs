const { readFileSync } = require('node:fs');
const { join } = require('node:path');

module.exports = {
  content: {
    relative: true,
    files: ['./site.css'],
    extract: { css: content => content.match(/[A-Za-z_][\w-]*/g) ?? [] },
  },
  corePlugins: [],
  plugins: [
    ({ addBase, postcss }) => {
      addBase(postcss.parse(readFileSync(join(__dirname, 'site.css'), 'utf8')).nodes);
    },
  ],
};
