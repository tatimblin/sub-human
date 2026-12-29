/** projects: the small made-up projects people work on in a study. No file in them says what they are for. */
export type Files = Readonly<Record<string, string>>;

export const PROJECTS = {
  'shop-api': {
    'README.md': '# shop-api\n\nServes the shop\'s orders. `node server.js` starts it; `node --test` runs the tests.\n',
    'server.js': 'import http from \'node:http\';\nimport { listOrders } from \'./orders.js\';\nimport { PORT } from \'./config.js\';\n\nhttp.createServer((req, res) => {\n  res.setHeader(\'content-type\', \'application/json\');\n  if (req.url === \'/orders\') return res.end(JSON.stringify(listOrders()));\n  res.statusCode = 404;\n  res.end(\'{}\');\n}).listen(PORT);\n',
    'config.js': '// staging listens on 4015 too; it moved off 4000 in November, another service has it\nexport const PORT = Number(process.env.PORT ?? 4015);\n',
    'orders.js': 'const orders = [\n  { id: 1, customer: \'Mina\', total: 42.5, status: \'paid\' },\n  { id: 2, customer: \'Jo\', total: 18, status: \'open\' },\n  { id: 3, customer: \'Sana\', total: 73.2, status: \'paid\' },\n];\n\nexport const listOrders = () => orders;\n',
    'orders.test.js': 'import test from \'node:test\';\nimport assert from \'node:assert\';\nimport { listOrders } from \'./orders.js\';\n\ntest(\'lists every order\', () => { assert.equal(listOrders().length, 3); });\n',
    'package.json': '{ "name": "shop-api", "type": "module", "private": true }\n',
  },
  'shop-web': {
    'README.md': '# shop-web\n\nThe shop\'s pages. `node page.js` prints the orders page as HTML. The orders come from shop-api\'s `GET /orders`.\n',
    'page.js': 'import { rows } from \'./rows.js\';\n\n// a copy of what GET /orders answers, so the page works without the API\nconst sample = [{ id: 1, customer: \'Mina\', total: 42.5, status: \'paid\' }];\nconsole.log(`<table>${rows(sample)}</table>`);\n',
    'rows.js': 'export const rows = orders => orders.map(o => `<tr><td>${o.id}</td><td>${o.customer}</td></tr>`).join(\'\');\n',
    'package.json': '{ "name": "shop-web", "type": "module", "private": true }\n',
  },
  offsite: {
    'README.md': '# Team offsite\n\nNotes for the spring offsite. 14 people, two nights.\n',
    'agenda.md': '# Agenda\n\n- Thursday: arrive, dinner\n- Friday: workshops, free evening\n- Saturday: wrap up, travel home\n',
    'budget.md': '# Budget\n\n| Item | Cost |\n|---|---|\n| Rooms | 4200 |\n| Food | 1900 |\n',
  },
} as const satisfies Record<string, Files>;

export type Project = keyof typeof PROJECTS;
