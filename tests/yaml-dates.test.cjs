const assert = require('node:assert/strict');
const test = require('node:test');
const esbuild = require('esbuild');

class TFile {
	constructor(path) {
		this.path = path;
		this.basename = path.replace(/\.md$/, '');
		this.extension = 'md';
	}
}

const obsidian = {
	Plugin: class {},
	ItemView: class {},
	Modal: class {},
	PluginSettingTab: class {},
	AbstractInputSuggest: class {},
	TFile,
	moment: require('moment'),
};

const bundle = esbuild.buildSync({
	entryPoints: ['src/main.ts'],
	bundle: true,
	platform: 'node',
	format: 'cjs',
	external: ['obsidian'],
	write: false,
}).outputFiles[0].text;
const pluginModule = { exports: {} };
new Function('module', 'exports', 'require', bundle)(
	pluginModule,
	pluginModule.exports,
	(name) => (name === 'obsidian' ? obsidian : require(name))
);
const OZCalendarPlugin = pluginModule.exports.default;

function createPlugin(file, frontmatter, useObsidianLanguage) {
	const plugin = new OZCalendarPlugin();
	plugin.dayjs.extend(require('dayjs/plugin/customParseFormat'));
	plugin.settings = {
		dateSource: 'yaml',
		yamlKey: 'date',
		dateFormat: 'YYYY-MM-DD',
		useObsidianLanguage,
		weeklyNotesEnabled: false,
	};
	plugin.app = {
		vault: { getMarkdownFiles: () => [file] },
		metadataCache: {
			getFileCache: () => ({ frontmatter }),
			getCache: () => ({ frontmatter }),
		},
	};
	plugin.calendarForceUpdate = () => {};
	return plugin;
}

for (const useObsidianLanguage of [false, true]) {
	test(`YAML date lists work for initial and live updates (Obsidian language: ${useObsidianLanguage})`, () => {
		const file = new TFile('note1.md');
		const frontmatter = {
			date: [
				'[[2026-11-19]]', '[[2026-11-21]]', '2026-11-19', 'not a date',
				'2026-02-31', null, { date: '2026-11-23' },
			],
		};
		const plugin = createPlugin(file, frontmatter, useObsidianLanguage);
		const item = { type: 'note', displayName: 'note1', path: 'note1.md' };

		assert.deepEqual(plugin.getNotesWithDates(), {
			'2026-11-19': [item],
			'2026-11-21': [item],
		});
		assert.equal(plugin.scanTFileDate(file), true);
		assert.deepEqual(plugin.OZCALENDARDAYS_STATE, plugin.getNotesWithDates());

		const other = { type: 'note', displayName: 'other', path: 'other.md' };
		plugin.OZCALENDARDAYS_STATE['2026-11-19'].push(other);
		plugin.handleCacheChange(file, '', { frontmatter: { date: ['2026-11-21', '2026-11-22'] } });
		assert.deepEqual(plugin.OZCALENDARDAYS_STATE['2026-11-19'], [other]);
		assert.deepEqual(plugin.OZCALENDARDAYS_STATE['2026-11-21'], [item]);
		assert.deepEqual(plugin.OZCALENDARDAYS_STATE['2026-11-22'], [item]);

		plugin.handleCacheChange(file, '', { frontmatter: { date: ['invalid', '2026-02-31', null] } });
		assert.deepEqual(plugin.OZCALENDARDAYS_STATE['2026-11-19'], [other]);
		assert.deepEqual(plugin.OZCALENDARDAYS_STATE['2026-11-21'], []);
		assert.deepEqual(plugin.OZCALENDARDAYS_STATE['2026-11-22'], []);
		assert.deepEqual(plugin.getNotesWithDates()['2026-11-19'], [item]);
	});

	test(`scalar YAML dates retain existing behavior (Obsidian language: ${useObsidianLanguage})`, () => {
		const file = new TFile('note.md');
		const plugin = createPlugin(file, { date: '2026-11-19 extra' }, useObsidianLanguage);
		assert.equal(plugin.getNotesWithDates()['2026-11-19'][0].path, file.path);
		plugin.handleCacheChange(file, '', { frontmatter: { date: '2026-11-21' } });
		assert.equal(plugin.OZCALENDARDAYS_STATE['2026-11-21'][0].path, file.path);
		assert.deepEqual(plugin.parseYamlDates('invalid'), ['Invalid Date']);
		assert.deepEqual(plugin.parseYamlDates([]), []);
	});
}

test('YAML date lists honor the configured Obsidian language', () => {
	const moment = obsidian.moment;
	require('moment/locale/es');
	const file = new TFile('note.md');
	const plugin = createPlugin(file, { date: ['19 noviembre 2026', '21 noviembre 2026'] }, true);
	plugin.settings.dateFormat = 'D MMMM YYYY';
	try {
		moment.locale('es');
		assert.deepEqual(Object.keys(plugin.getNotesWithDates()), ['2026-11-19', '2026-11-21']);
	} finally {
		moment.locale('en');
	}
});

for (const useObsidianLanguage of [false, true]) {
	test(`YAML date lists accept linked date-only values with the default date-time format (Obsidian language: ${useObsidianLanguage})`, () => {
	const file = new TFile('note.md');
	const plugin = createPlugin(file, { date: ['[[2026-12-01]]', '[[2026-12-04]]'] }, useObsidianLanguage);
	plugin.settings.dateFormat = 'YYYY-MM-DD HH:mm:ss';
	assert.deepEqual(Object.keys(plugin.getNotesWithDates()), ['2026-12-01', '2026-12-04']);
	});
}
