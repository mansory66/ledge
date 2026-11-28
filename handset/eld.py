"""AAC-ELD audio from the device, decoded on Windows.

The screen stream can carry the device's sound as Apple AAC-ELD (48 kHz stereo, 480 samples a
frame). pymobiledevice3 decodes it with macOS's AudioToolbox only, so on Windows Pane left the
sound off. FFmpeg's own AAC decoder (through PyAV) reads AAC-ELD too; this class has the same
interface as pymobiledevice3's AACELDDecoder, and install() puts it in its place.
"""

from __future__ import annotations

import logging
import sys
from array import array

log = logging.getLogger(__name__)

# The AudioSpecificConfig the device advertises is F8 E6 40 00: ER AAC ELD (39), 48 kHz, stereo,
# with frameLengthFlag 0 (512 samples). Its frames are really 480 samples, which macOS is told
# separately; FFmpeg reads the length from the config, so the flag is set (0x40 -> 0x50).
ASC_480 = bytes([0xF8, 0xE6, 0x50, 0x00])
HEADROOM = 0.5  # -6 dB


class AVEldDecoder:
    """One AAC-ELD access unit in, its s16le 48 kHz stereo PCM out (1920 bytes)."""

    def __init__(self, magic_cookie: bytes | None = None) -> None:
        import av

        self._ctx = av.CodecContext.create("aac", "r")
        self._ctx.extradata = ASC_480
        self._ctx.sample_rate = 48000
        self._ctx.layout = "stereo"
        self._ctx.open()
        self._out = av.AudioResampler(format="flt", layout="stereo", rate=48000)
        self.peak = 0.0  # the loudest sample so far (1.0 = full scale), for checks

    def decode(self, au: bytes) -> bytes:
        import av

        pcm = array("h")
        for frame in self._ctx.decode(av.Packet(au)):
            for out in self._out.resample(frame):
                f = array("f")
                f.frombytes(bytes(out.planes[0])[: out.samples * 8])
                if f:
                    self.peak = max(self.peak, max(f), -min(f))
                # the decoder runs past full scale on loud passages; converting straight to
                # 16 bit clipped those peaks flat, so the samples get headroom first
                pcm.extend(max(-32768, min(32767, int(v * HEADROOM * 32767))) for v in f)
        return pcm.tobytes()


def install() -> bool:
    """Use the FFmpeg decoder for the stream's audio on Windows. False when PyAV is missing."""
    if sys.platform == "darwin":
        return True
    try:
        import av  # noqa: F401

        from pymobiledevice3.remote.core_device import screen_stream
    except ImportError:
        log.info("no PyAV: the device's sound stays off")
        return False
    screen_stream.AACELDDecoder = AVEldDecoder
    screen_stream.ScreenStreamServer._missing_audio_deps = staticmethod(lambda: [])
    return True
