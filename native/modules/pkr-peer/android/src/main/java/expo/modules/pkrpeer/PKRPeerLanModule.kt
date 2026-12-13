package expo.modules.pkrpeer

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.DataInputStream
import java.io.DataOutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket

class PKRPeerLanModule : Module() {
  private val port = 39427
  private val limit = 3000000
  private fun address(ip: String): InetAddress {
    val parts = ip.split(".").map { it.toIntOrNull() ?: -1 }
    require(parts.size == 4 && parts.all { it in 0..255 } && parts.joinToString(".") == ip)
    require(parts[0] == 10 || (parts[0] == 172 && parts[1] in 16..31) || (parts[0] == 192 && parts[1] == 168))
    return InetAddress.getByName(ip)
  }
  override fun definition() = ModuleDefinition {
    Name("PKRPeerLan")
    AsyncFunction("receive") { ip: String, timeoutMs: Int ->
      ServerSocket().use { listener ->
        listener.reuseAddress = true
        listener.soTimeout = timeoutMs.coerceIn(1000, 90000)
        listener.bind(InetSocketAddress(address(ip), port), 1)
        listener.accept().use { socket ->
          require(socket.inetAddress.isSiteLocalAddress)
          socket.soTimeout = 10000
          DataInputStream(socket.getInputStream()).use { input ->
            val size = input.readInt()
            require(size in 1..limit)
            val bytes = ByteArray(size)
            input.readFully(bytes)
            String(bytes, Charsets.US_ASCII)
          }
        }
      }
    }
    AsyncFunction("send") { ip: String, payload: String ->
      val bytes = payload.toByteArray(Charsets.US_ASCII)
      require(bytes.size in 1..limit)
      Socket().use { socket ->
        socket.connect(InetSocketAddress(address(ip), port), 8000)
        socket.soTimeout = 10000
        DataOutputStream(socket.getOutputStream()).use { output ->
          output.writeInt(bytes.size)
          output.write(bytes)
          output.flush()
        }
      }
    }
  }
}
