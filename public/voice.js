// The pool accepts mono 16 kHz PCM and returns mono 24 kHz PCM.
export async function startVoice(ticket, update, ended) {
  const context = new AudioContext({ sampleRate: 48000 });
  let stream,
    socket,
    mic,
    endedAlready = false,
    next = 0;
  const playing = new Set();
  function interrupt() {
    for (const source of playing) source.stop();
    playing.clear();
    next = 0;
  }
  function close(reason = 'Call ended') {
    if (endedAlready) return;
    endedAlready = true;
    interrupt();
    stream?.getTracks().forEach((t) => t.stop());
    mic?.disconnect();
    socket?.close();
    context.close();
    ended(reason);
  }
  try {
    await context.resume();
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
    });
    await context.audioWorklet.addModule('/mic.js');
    mic = new AudioWorkletNode(context, 'mic');
    const src = context.createMediaStreamSource(stream);
    const mute = context.createGain();
    mute.gain.value = 0;
    const key = await ticket();
    socket = new WebSocket(
      (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/voice',
      key,
    );
    socket.binaryType = 'arraybuffer';
    let connected = false;
    socket.onmessage = ({ data }) => {
      if (endedAlready) return;
      if (typeof data === 'string') {
        const event = JSON.parse(data);
        if (event.event === 'ready' && !connected) {
          connected = true;
          src.connect(mic).connect(mute).connect(context.destination);
          mic.port.onmessage = (e) => {
            if (socket.readyState === 1 && socket.bufferedAmount < 64000) socket.send(e.data);
          };
        }
        if (event.event === 'output.interrupted') interrupt();
        update(event);
        return;
      }
      if (!data.byteLength || data.byteLength % 2) return;
      const pcm = new Int16Array(data);
      const buffer = context.createBuffer(1, pcm.length, 24000);
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < pcm.length; i++) samples[i] = pcm[i] / 32768;
      const out = context.createBufferSource();
      out.buffer = buffer;
      out.connect(context.destination);
      playing.add(out);
      out.onended = () => playing.delete(out);
      next = Math.max(context.currentTime + 0.03, next);
      out.start(next);
      next += buffer.duration;
    };
    socket.onclose = (e) =>
      close(e.code === 1000 ? 'Call ended' : 'Voice pool unavailable. Try again shortly.');
    socket.onerror = () => close('Could not connect to the voice pool.');
    stream.getAudioTracks()[0].onended = () => close();
    return {
      close,
      mute(on) {
        stream.getAudioTracks()[0].enabled = !on;
      },
    };
  } catch (e) {
    close(e.name === 'NotAllowedError' ? 'Allow microphone access to start.' : e.message);
  }
}
