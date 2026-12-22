// Runs the main-process modules without Electron, in a throwaway home folder.
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cheating-papi-test-'));
process.env.USERPROFILE = home;
process.env.HOME = home;
process.on('exit', () => fs.rmSync(home, { recursive: true, force: true }));

const sent = []; // everything the app would show: { channel, data }
const electron = {
    BrowserWindow: { getAllWindows: () => [{ isDestroyed: () => false, webContents: { send: (channel, data) => sent.push({ channel, data }) } }] },
    ipcMain: { handle() {}, on() {} },
    dialog: {},
    shell: {},
    app: { getPath: () => home },
};
const load = Module._load;
Module._load = (request, ...rest) => (request === 'electron' ? electron : load(request, ...rest));

const storage = require('../src/storage');
storage.initializeStorage();
if (!storage.getConfigDir().startsWith(home)) throw new Error('Tests must not touch the real settings');

/** 100 ms chunks of 24 kHz PCM16, as the renderer sends them. level 0 is silence. */
function chunk(level) {
    const pcm = Buffer.alloc(4800);
    for (let i = 0; i < 2400; i++) pcm.writeInt16LE(Math.round(Math.sin(i / 8) * level * Math.SQRT2 * 32767), i * 2);
    return pcm;
}

module.exports = { sent, storage, chunk, home };
