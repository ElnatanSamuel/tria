import AppKit
import AVFoundation
import Speech
import Accelerate

func send(_ key: String, _ value: String) {
    let data = try! JSONSerialization.data(withJSONObject: [key:value])
    FileHandle.standardOutput.write(data + Data([10]))
}

// Keep the tap format native. Only Whisper needs mono 16 kHz PCM.
final class PCMEncoder {
    let converter: AVAudioConverter
    let format = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000,
                               channels: 1, interleaved: false)!
    init?(_ source: AVAudioFormat) {
        guard let resampler = AVAudioConverter(from: source, to: format) else { return nil }
        converter = resampler
    }

    func encode(_ input: AVAudioPCMBuffer) -> Data? {
        let frames = ceil(Double(input.frameLength) * format.sampleRate / input.format.sampleRate)
        guard let output = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: UInt32(frames) + 64)
            else { return nil }
        var available = true
        var error: NSError?
        let result = converter.convert(to: output, error: &error) { _, status in
            if available {
                available = false
                status.pointee = .haveData
                return input
            }
            status.pointee = .noDataNow
            return nil
        }
        guard result != .error, let samples = output.int16ChannelData else { return nil }
        return Data(bytes: samples[0], count: Int(output.frameLength) * 2)
    }
}

func level(_ buffer: AVAudioPCMBuffer) -> Float {
    guard let channels = buffer.floatChannelData, buffer.frameLength > 0 else { return 0 }
    var rms: Float = 0
    vDSP_rmsqv(channels[0], 1, &rms, vDSP_Length(buffer.frameLength))
    return min(1, max(0, (20 * log10(max(rms, 0.00001)) + 60) / 52))
}

final class Dictation {
    let whisper = CommandLine.arguments.contains("--whisper")
    let engine = AVAudioEngine()
    lazy var recognizer = SFSpeechRecognizer(locale: Locale.current)
    lazy var request = SFSpeechAudioBufferRecognitionRequest()
    var task: SFSpeechRecognitionTask?
    var listening = false
    var finishing = false
    var transcript = ""

    func start() {
        DispatchQueue.global().async {
            let action = readLine()
            DispatchQueue.main.async {
                if action == "finish" { self.finish() } else { self.discard() }
            }
        }
        if whisper { microphone(); return }
        guard let recognizer = recognizer, recognizer.supportsOnDeviceRecognition else {
            fail("On-device speech recognition unavailable for this language. Choose Whisper in /voice.")
        }
        SFSpeechRecognizer.requestAuthorization { state in
            DispatchQueue.main.async {
                guard state == .authorized else { self.fail("Allow Speech Recognition in System Settings → Privacy & Security.") }
                self.microphone()
            }
        }
    }

    func microphone() {
        AVCaptureDevice.requestAccess(for: .audio) { allowed in
            DispatchQueue.main.async {
                guard allowed else { self.fail("Allow Microphone access in System Settings → Privacy & Security.") }
                self.listen()
            }
        }
    }

    func listen() {
        let node = engine.inputNode
        let format = node.outputFormat(forBus: 0)
        guard format.sampleRate > 0 && format.channelCount > 0 else { fail("Choose a working microphone in Sound settings.") }
        let encoder = whisper ? PCMEncoder(format) : nil
        if whisper && encoder == nil { fail("Cannot convert this microphone's audio.") }
        if !whisper {
            guard let recognizer = recognizer, recognizer.isAvailable else { fail("Speech recognition unavailable.") }
            request.requiresOnDeviceRecognition = true
            request.shouldReportPartialResults = true
            task = recognizer.recognitionTask(with: request) { result, error in
                DispatchQueue.main.async {
                    if let result = result {
                        self.transcript = result.bestTranscription.formattedString
                        send("partial", self.transcript)
                        if result.isFinal { self.complete() }
                    }
                    if let error = error {
                        if self.finishing && !self.transcript.isEmpty { self.complete() }
                        self.fail(error.localizedDescription)
                    }
                }
            }
        }
        let speech = whisper ? nil : request
        node.installTap(onBus: 0, bufferSize: AVAudioFrameCount(format.sampleRate / 12), format: format) { buffer, _ in
            let meter = level(buffer)
            let pcm = encoder?.encode(buffer)
            speech?.append(buffer)
            DispatchQueue.main.async {
                guard self.listening else { return }
                if let pcm = pcm { send("pcm", pcm.base64EncodedString()) }
                else if self.whisper { self.fail("Microphone conversion failed.") }
                send("level", String(meter))
            }
        }
        do { try engine.start() } catch { fail(error.localizedDescription) }
        listening = true
        send("status", whisper ? "Whisper" : "Apple")
        DispatchQueue.main.asyncAfter(deadline: .now() + (whisper ? 120 : 55)) { self.finish() }
    }

    func stop() {
        guard listening else { return }
        listening = false
        engine.stop()
        engine.inputNode.removeTap(onBus: 0)
        if !whisper { request.endAudio() }
    }
    func finish() {
        if finishing { return }
        guard listening else { discard() }
        finishing = true
        stop()
        if whisper { send("recorded", "ok"); exit(0) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) { self.complete() }
    }
    func complete() -> Never {
        stop()
        if transcript.isEmpty { fail("No speech detected. Check the microphone and try again.") }
        send("text", transcript)
        exit(0)
    }
    func fail(_ message: String) -> Never { stop(); send("error", message); exit(1) }
    func discard() -> Never { stop(); task?.cancel(); exit(0) }
}
if CommandLine.arguments.contains("--check") {
    send("status", "Tria Dictation ready")
    exit(0)
}
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let voice = Dictation()
DispatchQueue.main.async { voice.start() }
app.run()
