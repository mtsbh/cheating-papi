// Runs in its own process: finding the speakers of a long call takes minutes and would freeze the app.
// Receives { wavPath, segmentationModel, embeddingModel, count, threads }, answers { turns } or { error }.

const fs = require('fs');

const port = process.parentPort; // Electron utility process
const send = message => (port ? port.postMessage(message) : process.send(message));

/** 16 kHz mono PCM16 as written by recorder.js. */
function readSamples(wavPath) {
    const pcm = fs.readFileSync(wavPath).subarray(44);
    const samples = new Float32Array(pcm.length >> 1);
    for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2) / 32768;
    return samples;
}

function findTurns({ wavPath, segmentationModel, embeddingModel, count, threads }) {
    const { OfflineSpeakerDiarization } = require('sherpa-onnx-node');
    const diarizer = new OfflineSpeakerDiarization({
        segmentation: { pyannote: { model: segmentationModel }, numThreads: threads },
        embedding: { model: embeddingModel, numThreads: threads },
        // Higher threshold = fewer people. 0.7 gave the right number most often on recordings with a known number.
        clustering: { numClusters: count || -1, threshold: 0.7 },
        minDurationOn: 0.3,
        minDurationOff: 0.5,
    });
    if (diarizer.sampleRate !== 16000) throw new Error('Unexpected model sample rate');
    return diarizer.process(readSamples(wavPath));
}

function onMessage(job) {
    try {
        send({ turns: findTurns(job) });
    } catch (error) {
        send({ error: error.message || String(error) });
    }
}

if (port) port.on('message', event => onMessage(event.data));
else process.on('message', onMessage);
