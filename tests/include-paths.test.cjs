const test = require('node:test'),
	assert = require('node:assert/strict');
const { setup, buf, hash, load } = require('./data-harness.cjs');

test('an included .obsidian folder uploads while its sibling stays excluded', async () => {
	const x = await setup({
		local: {
			'.obsidian/plugins/templater/data.json': 'TEMPLATER',
			'.obsidian/app.json': 'APP',
		},
		unindexed: ['.obsidian/plugins/templater/data.json', '.obsidian/app.json'],
	});
	x.settings.syncIncludePaths = ['.obsidian/plugins/templater'];
	const result = await x.engine.runSync(true);
	assert.equal(result.uploaded, 1);
	assert.equal(
		x.tree.get('.obsidian/plugins/templater/data.json'),
		await hash(buf('TEMPLATER')),
	);
	assert.equal(x.tree.has('.obsidian/app.json'), false);
});

test('an included remote file downloads into missing hidden folders', async () => {
	const x = await setup({
		remote: { '.obsidian/plugins/templater/data.json': 'REMOTE' },
	});
	x.settings.syncIncludePaths = ['.obsidian/plugins/templater'];
	const result = await x.engine.runSync(true);
	assert.equal(result.downloaded, 1);
	assert.equal(x.text('.obsidian/plugins/templater/data.json'), 'REMOTE');
});

test('a non-included .obsidian file is not downloaded', async () => {
	const x = await setup({
		remote: {
			'.obsidian/app.json': 'APP',
			'.obsidian/plugins/templater/data.json': 'TEMPLATER',
		},
	});
	x.settings.syncIncludePaths = ['.obsidian/plugins/templater'];
	const result = await x.engine.runSync(true);
	assert.equal(result.downloaded, 1);
	assert.equal(x.disk.has('.obsidian/app.json'), false);
	assert.equal(x.text('.obsidian/plugins/templater/data.json'), 'TEMPLATER');
});

test('ignore rules win over an include', async () => {
	const x = await setup({
		local: { '.obsidian/plugins/templater/data.json': 'LOCAL' },
		unindexed: ['.obsidian/plugins/templater/data.json'],
		ignore: 'data.json',
	});
	x.settings.syncIncludePaths = ['.obsidian/plugins/templater'];
	const result = await x.engine.runSync(true);
	assert.equal(result.uploaded, 0);
	assert.equal(x.tree.size, 0);
});

test('.trash inside an included folder stays excluded', async () => {
	const x = await setup({
		local: { '.obsidian/plugins/templater/.trash/old.md': 'OLD' },
		unindexed: ['.obsidian/plugins/templater/.trash/old.md'],
	});
	x.settings.syncIncludePaths = ['.obsidian/plugins/templater'];
	const result = await x.engine.runSync(true);
	assert.equal(result.uploaded, 0);
	assert.equal(x.tree.size, 0);
});

test('a hidden folder outside .obsidian can be included', async () => {
	const x = await setup({
		local: { '.snippets/note.md': 'NOTE' },
		unindexed: ['.snippets/note.md'],
	});
	x.settings.syncIncludePaths = ['.snippets'];
	const result = await x.engine.runSync(true);
	assert.equal(result.uploaded, 1);
	assert.equal(x.tree.get('.snippets/note.md'), await hash(buf('NOTE')));
});

test('removing an include deletes nothing and drops its state', async () => {
	const x = await setup({
		local: { '.obsidian/plugins/x/data.json': 'SAME' },
		remote: { '.obsidian/plugins/x/data.json': 'SAME' },
		base: { '.obsidian/plugins/x/data.json': 'SAME' },
		unindexed: ['.obsidian/plugins/x/data.json'],
	});
	x.settings.syncIncludePaths = ['.obsidian/plugins/x'];
	await x.engine.runSync(true);
	x.settings.syncIncludePaths = [];
	const result = await x.engine.runSync(true);
	assert.equal(result.uploaded, 0);
	assert.equal(result.downloaded, 0);
	assert.equal(x.tree.has('.obsidian/plugins/x/data.json'), true);
	assert.equal(x.disk.has('.obsidian/plugins/x/data.json'), true);
	assert.equal(
		x.settings.lastSyncState['.obsidian/plugins/x/data.json'],
		undefined,
	);
});

test('overlapping includes sync a file once', async () => {
	const x = await setup({
		local: { '.obsidian/plugins/x/data.json': 'DATA' },
		unindexed: ['.obsidian/plugins/x/data.json'],
	});
	x.settings.syncIncludePaths = [
		'.obsidian/plugins/x',
		'.obsidian/plugins/x/data.json',
	];
	const result = await x.engine.runSync(true);
	assert.equal(result.uploaded, 1);
});

test('an unreadable included file is not deleted remotely', async () => {
	const x = await setup({
		local: { '.obsidian/plugins/x/data.json': 'LOCAL' },
		remote: { '.obsidian/plugins/x/data.json': 'BASE' },
		base: { '.obsidian/plugins/x/data.json': 'BASE' },
		unindexed: ['.obsidian/plugins/x/data.json'],
		readFails: ['.obsidian/plugins/x/data.json'],
	});
	x.settings.syncIncludePaths = ['.obsidian/plugins/x'];
	const result = await x.engine.runSync(true);
	assert.equal(result.unreadable, 1);
	assert.equal(x.tree.has('.obsidian/plugins/x/data.json'), true);
});

test('a folder that cannot be listed is left untouched remotely', async () => {
	const x = await setup({
		remote: { '.obsidian/plugins/x/data.json': 'BASE' },
		base: { '.obsidian/plugins/x/data.json': 'BASE' },
		folders: ['.obsidian/plugins/x'],
	});
	x.settings.syncIncludePaths = ['.obsidian/plugins/x'];
	x.engine.app.vault.adapter.list = async () => {
		throw Error('synthetic list error');
	};
	const result = await x.engine.runSync(true);
	assert.equal(result.unreadable, 1);
	assert.equal(x.tree.has('.obsidian/plugins/x/data.json'), true);
});

test('invalid include paths are rejected', async () => {
	const { normalizeIncludePath } = load('include-paths');
	for (const value of [
		'',
		'  ',
		'../outside',
		'/absolute',
		'C:\\Windows',
		'.',
		'a/../b',
	]) {
		assert.equal(normalizeIncludePath(value), null, value);
	}
	assert.equal(
		normalizeIncludePath('.obsidian\\plugins\\x/'),
		'.obsidian/plugins/x',
	);
	assert.equal(normalizeIncludePath('./notes/'), 'notes');
});
