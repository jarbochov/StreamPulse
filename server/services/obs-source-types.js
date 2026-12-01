function isAudioOnlyInputKind(kind = '') {
    return /^(?:wasapi_|coreaudio_|pulse_|alsa_|jack_|asio_|sck_audio(?:_|$)|mac_sck_audio(?:_|$)|macos[-_]audio[-_]capture(?:_|$)|pipewire[-_]audio[-_]|audio_(?:input|output|process)_capture(?:_|$)|win-capture-audio(?:_|$))/i.test(String(kind));
}

module.exports = { isAudioOnlyInputKind };
