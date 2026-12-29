import ExpoModulesCore
import Network
import Foundation

public class PKRPeerLanModule: Module {
  private let port = NWEndpoint.Port(rawValue: 39427)!
  private let limit = 3_000_000
  private func local(_ ip: String) -> Bool {
    let parts = ip.split(separator: ".", omittingEmptySubsequences: false)
    let n = parts.compactMap { Int($0) }
    guard n.count == 4, n.allSatisfy({ (0...255).contains($0) }), n.map({ String($0) }).joined(separator: ".") == ip else { return false }
    return n[0] == 10 || (n[0] == 172 && (16...31).contains(n[1])) || (n[0] == 192 && n[1] == 168)
  }
  public func definition() -> ModuleDefinition {
    Name("PKRPeerLan")
    AsyncFunction("send") { (ip: String, payload: String, promise: Promise) in
      guard self.local(ip), let bytes = payload.data(using: .ascii), (1...self.limit).contains(bytes.count) else {
        promise.reject("PKR_LAN_INPUT", "Invalid local address or payload"); return
      }
      let queue = DispatchQueue(label: "pkr.peer.send")
      let c = NWConnection(host: NWEndpoint.Host(ip), port: self.port, using: .tcp)
      var done = false
      func finish(_ error: String?) {
        guard !done else { return }; done = true; c.cancel()
        if let e = error { promise.reject("PKR_LAN_SEND", e) } else { promise.resolve(nil) }
      }
      c.stateUpdateHandler = { state in
        switch state {
        case .ready:
          var length = UInt32(bytes.count).bigEndian
          var frame = Data(bytes: &length, count: 4); frame.append(bytes)
          c.send(content: frame, completion: .contentProcessed { error in finish(error?.localizedDescription) })
        case .failed(let error): finish(error.localizedDescription)
        default: break
        }
      }
      c.start(queue: queue)
      queue.asyncAfter(deadline: .now() + 15) { finish("Local transfer timed out") }
    }
    AsyncFunction("receive") { (ip: String, timeoutMs: Int, promise: Promise) in
      guard self.local(ip) else { promise.reject("PKR_LAN_INPUT", "Invalid local address"); return }
      let queue = DispatchQueue(label: "pkr.peer.receive")
      let params = NWParameters.tcp
      params.requiredLocalEndpoint = .hostPort(host: NWEndpoint.Host(ip), port: self.port)
      do {
        let listener = try NWListener(using: params)
        var connection: NWConnection?
        var done = false
        func finish(_ value: String?, _ error: String?) {
          guard !done else { return }; done = true
          connection?.cancel(); listener.cancel()
          if let value = value { promise.resolve(value) }
          else { promise.reject("PKR_LAN_RECEIVE", error ?? "Invalid local checkpoint") }
        }
        listener.stateUpdateHandler = { state in
          if case .failed(let error) = state { finish(nil, error.localizedDescription) }
        }
        listener.newConnectionHandler = { c in
          guard connection == nil else { c.cancel(); return }
          if case .hostPort(let host, _) = c.endpoint {
            guard self.local(String(describing: host)) else { c.cancel(); return }
          } else { c.cancel(); return }
          connection = c
          c.start(queue: queue)
          c.receive(minimumIncompleteLength: 4, maximumLength: 4) { data, _, _, error in
            guard error == nil, let data = data, data.count == 4 else { finish(nil, "Missing local frame header"); return }
            let size = data.reduce(0) { ($0 << 8) | Int($1) }
            guard (1...self.limit).contains(size) else { finish(nil, "Invalid local frame length"); return }
            c.receive(minimumIncompleteLength: size, maximumLength: size) { payload, _, _, error in
              guard error == nil, let payload = payload, payload.count == size, let value = String(data: payload, encoding: .ascii) else {
                finish(nil, "Incomplete local checkpoint"); return
              }
              finish(value, nil)
            }
          }
          queue.asyncAfter(deadline: .now() + 15) { finish(nil, "Local connection timed out") }
        }
        listener.start(queue: queue)
        queue.asyncAfter(deadline: .now() + Double(max(1000, min(90000, timeoutMs))) / 1000.0) { finish(nil, "No standby checkpoint received") }
      } catch { promise.reject("PKR_LAN_RECEIVE", error.localizedDescription) }
    }
  }
}
