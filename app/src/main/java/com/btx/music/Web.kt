package com.btx.music

import java.net.HttpURLConnection
import java.net.URL

/** Acesso HTTPS para feeds, páginas e arquivos de podcast. */
object Web {
    /** Segue os redirecionamentos, sempre por HTTPS. Quem chama deve fechar a conexão. */
    fun open(address: String): HttpURLConnection {
        var url = URL(Podcast.secure(address))
        repeat(10) {
            check(url.protocol == "https") { "Use um endereço https://" }
            val connection = url.openConnection() as HttpURLConnection
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 20000
            connection.readTimeout = 30000
            connection.setRequestProperty("User-Agent", "BTXMusicPlus/2.2 (Android)")
            val code = connection.responseCode
            if (code in 200..299) return connection
            val next = connection.getHeaderField("Location")
            connection.disconnect()
            check(code in 300..399 && next != null) { "O site respondeu com erro $code" }
            url = URL(Podcast.secure(URL(url, next).toString()))
        }
        error("Redirecionamentos demais")
    }
}
