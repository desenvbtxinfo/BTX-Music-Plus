package com.btx.music

import android.Manifest
import android.app.Activity
import android.content.ClipboardManager
import android.content.ContentUris
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.MediaStore
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.Locale
import kotlin.concurrent.thread

private val AUDIO_EXTENSIONS = setOf("mp3", "wav", "m4a", "aac", "ogg", "opus", "flac")
private const val HOST = "appassets.androidplatform.net"
private const val REQ_AUDIO = 1
private const val REQ_FILES = 2
private const val REQ_NOTIFY = 3

class MainActivity : Activity() {
    companion object {
        var instance: MainActivity? = null
    }

    private var web: WebView? = null
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var pageReady = false
    private var pendingAuth: String? = null
    private var askedNotify = false
    private var busy = false

    @Volatile
    private var updatedForStream = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        instance = this
        val view = WebView(this)
        web = view
        view.setBackgroundColor(Color.parseColor("#0B0D17"))
        setContentView(view)
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
        }
        view.addJavascriptInterface(Bridge(), "BTXNative")
        view.webViewClient = object : WebViewClient() {
            override fun onPageFinished(v: WebView, url: String) {
                pageReady = true
                v.postDelayed({ deliverAuth() }, 800)
            }

            override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest) =
                if (r.url.host == HOST) serve(r.url.path ?: "") else null

            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                if (r.url.host == HOST) return false
                openExternal(r.url)
                return true
            }
        }
        view.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                v: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams
            ): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                val pick = Intent(Intent.ACTION_GET_CONTENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("audio/*")
                    .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                try {
                    startActivityForResult(pick, REQ_FILES)
                } catch (e: Exception) {
                    callback.onReceiveValue(null)
                    fileCallback = null
                }
                return true
            }
        }
        readAuth(intent)
        view.loadUrl("https://$HOST/index.html")
    }

    inner class Bridge {
        @JavascriptInterface
        fun scanMusic() = runOnUiThread {
            val permission = if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_AUDIO
            else Manifest.permission.READ_EXTERNAL_STORAGE
            if (checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED) scan()
            else requestPermissions(arrayOf(permission), REQ_AUDIO)
        }

        @JavascriptInterface
        fun openUrl(url: String) = runOnUiThread { openExternal(Uri.parse(url)) }

        @JavascriptInterface
        fun nowPlaying(title: String, artist: String, playing: Boolean) = runOnUiThread {
            if (playing && !askedNotify && Build.VERSION.SDK_INT >= 33 &&
                checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            ) {
                askedNotify = true
                requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQ_NOTIFY)
            }
            PlaybackService.show(this@MainActivity, title, artist, playing)
        }

        @JavascriptInterface
        fun paste() = runOnUiThread {
            val clipboard = getSystemService(ClipboardManager::class.java)
            val copied = clipboard.primaryClip?.getItemAt(0)?.text?.toString()?.trim()
            if (copied.isNullOrEmpty()) message("Nada para colar")
            else js("window.BTX&&BTX.onPaste(${JSONObject.quote(copied)})")
        }

        @JavascriptInterface
        fun download(url: String) = runOnUiThread {
            if (url.startsWith("https://")) {
                runTask("Baixando...") {
                    var existing = Library.recorded(applicationContext, Library.key(url))
                    if (existing == null) {
                        report(0, "Verificando se já foi baixada...", true)
                        // Se a consulta falhar, o download abaixo trata o erro.
                        val info = runCatching { Downloader.info(applicationContext, url) }.getOrNull()
                        if (info != null) existing = known(info)
                    }
                    if (existing != null) {
                        "Já baixada: ${existing.name}" to true
                    } else {
                        val saved = withRetry({ report(0, it, true) }) {
                            Downloader.download(applicationContext, url) { percent ->
                                report(percent, "Baixando...", true)
                            }
                        }
                        Library.remember(applicationContext, Library.key(url), saved.id, saved.name)
                        "Salvo em Música/BTX: ${saved.name}" to true
                    }
                }
            } else {
                report(0, "Cole um link que comece com https://", false)
            }
        }

        @JavascriptInterface
        fun downloadPlaylist(url: String) = runOnUiThread {
            if (url.startsWith("https://")) {
                runTask("Lendo a playlist...") { playlist(url) }
            } else {
                report(0, "Cole um link que comece com https://", false)
            }
        }

        @JavascriptInterface
        fun cancelDownload() = runOnUiThread { if (busy) Downloader.cancel() }

        @JavascriptInterface
        fun links(): String = Library.links(applicationContext)

        @JavascriptInterface
        fun freeSpace(trackId: String, mediaId: String, name: String, url: String): Boolean {
            val id = mediaId.toLongOrNull() ?: return false
            return Library.free(applicationContext, trackId, id, name, url)
        }

        @JavascriptInterface
        fun forget(url: String) {
            Library.forget(applicationContext, url)
        }

        // Lê um feed RSS ou a página de um episódio no site do Jovem Nerd.
        @JavascriptInterface
        fun podcast(requestId: Int, kind: String, url: String) {
            thread {
                val result = JSONObject()
                try {
                    require(url.startsWith("https://"))
                    if (kind == "page" || kind == "catalog") {
                        val host = Uri.parse(url).host.orEmpty().removePrefix("www.")
                        require(host == "jovemnerd.com.br")
                    }
                    val connection = Web.open(url)
                    try {
                        connection.inputStream.use { input ->
                            if (kind == "page") {
                                val found = Podcast.page(input.bufferedReader().readText())
                                    ?: error("Não achei o áudio nesta página")
                                result.put("url", found.url).put("title", found.title)
                            } else if (kind == "catalog") {
                                // Uma página da lista completa; uma página vazia indica o fim.
                                val page = runCatching { JSONArray(input.bufferedReader().readText()) }
                                    .getOrElse { error("O site do Jovem Nerd não mandou a lista de episódios") }
                                result.put("items", JSONArray().apply { Podcast.catalog(page).forEach { put(episodeJson(it)) } })
                                    .put("received", page.length())
                            } else {
                                val items = JSONArray()
                                Podcast.feed(input).forEach { items.put(episodeJson(it)) }
                                check(items.length() > 0) { "Nenhum episódio neste endereço" }
                                result.put("items", items)
                            }
                        }
                    } finally {
                        connection.disconnect()
                    }
                } catch (e: Exception) {
                    result.put("error", Downloader.describe(e))
                }
                js("window.BTX&&BTX.onPodcast($requestId,$result)")
            }
        }

        private fun episodeJson(it: Podcast.Episode) = JSONObject().put("title", it.title).put("url", it.url)
            .put("date", it.date).put("duration", it.duration)
            .put("people", JSONArray(it.people)).put("themes", JSONArray(it.themes))
            .put("show", it.show).put("page", it.page).put("popular", it.popular)

        // O título vira o nome do arquivo quando o episódio é baixado.
        @JavascriptInterface
        fun rememberEpisode(url: String, title: String) =
            Downloader.rememberEpisode(applicationContext, url, title)

        // Não usa a fila de downloads: dá para ouvir enquanto outra música baixa.
        @JavascriptInterface
        fun stream(requestId: Int, url: String) {
            thread {
                val result = runCatching {
                    require(url.startsWith("https://"))
                    try {
                        Downloader.stream(applicationContext, url, "stream-$requestId")
                    } catch (first: Exception) {
                        // Uma vez por abertura: atualiza o motor e tenta de novo.
                        if (busy || updatedForStream) throw first
                        updatedForStream = true
                        runCatching { Downloader.update(applicationContext) }
                        Downloader.stream(applicationContext, url, "stream-$requestId-2")
                    }
                }
                val found = result.getOrNull()
                val address = JSONObject.quote(found?.url.orEmpty())
                val title = JSONObject.quote(found?.title.orEmpty())
                val error = JSONObject.quote(
                    (result.exceptionOrNull() as? Exception)?.let { Downloader.describe(it) }.orEmpty()
                )
                js("window.BTX&&BTX.onStream($requestId,$address,$title,$error)")
            }
        }

        // Lê os vídeos de uma playlist para ouvir, sem baixar nada.
        @JavascriptInterface
        fun listLink(url: String) {
            thread {
                val result = JSONObject()
                try {
                    require(url.startsWith("https://"))
                    val list = Downloader.list(applicationContext, url, "list")
                    val items = JSONArray()
                    list.items.forEach {
                        items.put(JSONObject().put("url", it.url).put("title", it.title))
                    }
                    result.put("title", list.title).put("items", items)
                } catch (e: Exception) {
                    result.put("error", Downloader.describe(e))
                }
                js("window.BTX&&BTX.onList($result)")
            }
        }

        // Lê o título de um vídeo para adicionar só o link.
        @JavascriptInterface
        fun infoLink(url: String) {
            thread {
                val result = JSONObject().put("single", true)
                try {
                    require(url.startsWith("https://"))
                    val video = Downloader.info(applicationContext, url, "info")
                    val item = JSONObject().put("url", url).put("title", video.title)
                    result.put("items", JSONArray().put(item))
                } catch (e: Exception) {
                    result.put("error", Downloader.describe(e))
                }
                js("window.BTX&&BTX.onList($result)")
            }
        }

        // Baixa de novo uma música que estava só com o link.
        @JavascriptInterface
        fun restore(trackId: String, url: String) = runOnUiThread {
            val track = JSONObject.quote(trackId)
            if (busy || !url.startsWith("https://")) {
                js("window.BTX&&BTX.onRestoreFailed($track,'Aguarde o download atual terminar')")
            } else {
                runTask("Baixando de novo...") {
                    try {
                        val saved = withRetry({ report(0, it, true) }) {
                            Downloader.download(applicationContext, url) { percent ->
                                report(percent, "Baixando de novo...", true)
                            }
                        }
                        Library.remember(applicationContext, Library.key(url), saved.id, saved.name)
                        js("window.BTX&&BTX.onRestored($track,${saved.id},${JSONObject.quote(saved.name)},${saved.size})")
                        "Música baixada de novo" to false
                    } catch (e: Exception) {
                        val reason = if (Downloader.cancelled) "Download cancelado" else Downloader.describe(e)
                        js("window.BTX&&BTX.onRestoreFailed($track,${JSONObject.quote(reason)})")
                        throw e
                    }
                }
            }
        }

        @JavascriptInterface
        fun updateEngine() = runOnUiThread {
            runTask("Atualizando motor...") {
                Downloader.update(applicationContext)
                "Motor verificado." to false
            }
        }
    }

    // Baixa uma música por vez. Uma falha não interrompe as seguintes.
    private fun playlist(url: String): Pair<String, Boolean> {
        val list = Downloader.list(applicationContext, url)
        val total = list.items.size
        val titles = JSONArray()
        list.items.forEachIndexed { i, item -> titles.put(item.title.ifBlank { "Música ${i + 1}" }) }
        js("window.BTX&&BTX.onItems($titles)")
        val ids = JSONArray()
        var failed = 0
        var skipped = 0
        for ((index, item) in list.items.withIndex()) {
            if (Downloader.cancelled) break
            val label = "Música ${index + 1} de $total"
            report(0, "$label...", true)
            item(index, "running", 0)
            try {
                val existing = known(item)
                val saved = existing ?: withRetry({
                    report(0, "$label: $it", true)
                    item(index, "retry", 0, it)
                }) {
                    Downloader.download(applicationContext, item.url) { percent ->
                        report(percent, "$label...", true)
                        item(index, "running", percent)
                    }
                }.also { Library.remember(applicationContext, Library.key(item.url), it.id, it.name) }
                if (existing != null) skipped++
                item(index, if (existing != null) "exists" else "done", 100)
                ids.put(saved.freed ?: "device:${saved.id}")
                // Atualiza a playlist do app a cada música concluída.
                js("window.BTX&&BTX.onPlaylist(${JSONObject.quote(list.title)},$ids)")
            } catch (e: Exception) {
                if (!Downloader.cancelled) {
                    failed++
                    item(index, "error", 0, Downloader.describe(e))
                }
            }
        }
        var summary = "${ids.length() - skipped} nova(s), $skipped já baixada(s), de $total"
        if (failed > 0) summary += ", $failed com erro"
        if (Downloader.cancelled) summary = "Cancelado. $summary"
        return summary to (ids.length() > 0)
    }

    private fun known(video: Downloader.Item): Downloader.Saved? {
        val key = Library.key(video.url)
        Library.recorded(applicationContext, key)?.let { return it }
        // A busca por semelhança é um extra: se falhar (sem permissão), segue o download.
        val found = runCatching {
            Library.similar(applicationContext, video.title, video.seconds)
        }.getOrNull() ?: return null
        Library.remember(applicationContext, key, found.id, found.name)
        return found
    }

    // A cada erro: atualiza o motor e tenta a mesma música mais uma vez, mantendo a ordem.
    private fun <T> withRetry(notice: (String) -> Unit, work: () -> T): T {
        try {
            return work()
        } catch (first: Exception) {
            if (Downloader.cancelled) throw first
            notice("Erro. Atualizando o motor...")
            val updateError = runCatching { Downloader.update(applicationContext) }.exceptionOrNull()
            if (Downloader.cancelled) throw first
            notice("Tentando de novo...")
            try {
                return work()
            } catch (second: Exception) {
                var text = Downloader.describe(second) + "\nJá houve uma segunda tentativa."
                if (updateError != null) text += "\nNão foi possível atualizar o motor."
                throw IllegalStateException(text, second)
            }
        }
    }

    private fun item(index: Int, state: String, percent: Int, detail: String = "") =
        js("window.BTX&&BTX.onItem($index,'$state',$percent,${JSONObject.quote(detail)})")

    private fun report(percent: Int, status: String, running: Boolean) =
        js("window.BTX&&BTX.onDownload($percent,${JSONObject.quote(status)},$running)")

    // Um trabalho por vez. O segundo valor indica se a biblioteca deve ser atualizada.
    private fun runTask(label: String, work: () -> Pair<String, Boolean>) {
        if (busy) return
        busy = true
        Downloader.reset()
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        report(0, label, true)
        thread {
            var rescan = false
            var percent = 0
            val result = try {
                val done = work()
                rescan = done.second
                if (rescan && !Downloader.cancelled) percent = 100
                done.first
            } catch (e: Exception) {
                if (Downloader.cancelled) "Download cancelado" else "Erro: ${Downloader.describe(e)}"
            }
            runOnUiThread {
                busy = false
                window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                report(percent, result, false)
                if (rescan) Bridge().scanMusic()
            }
        }
    }

    private fun scan() {
        thread {
            try {
                val columns = arrayOf("_id", "_display_name", "title", "artist", "album", "_size", "date_added")
                val list = JSONArray()
                val cursor = contentResolver.query(
                    MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, columns,
                    // Muitos WAV não são marcados como música: Música e Download também valem.
                    "is_music != 0 OR relative_path LIKE 'Music/%' OR relative_path LIKE 'Download/%'",
                    null, null
                ) ?: error("Sem resposta")
                cursor.use { c ->
                    while (c.moveToNext()) {
                        val file = c.getString(1) ?: continue
                        if (file.substringAfterLast('.', "").lowercase(Locale.ROOT) !in AUDIO_EXTENSIONS) continue
                        list.put(
                            JSONObject()
                                .put("id", c.getLong(0))
                                .put("file", file)
                                .put("title", clean(c.getString(2)))
                                .put("artist", clean(c.getString(3)))
                                .put("album", clean(c.getString(4)))
                                .put("size", c.getLong(5))
                                .put("added", c.getLong(6) * 1000)
                        )
                    }
                }
                js("window.BTX&&BTX.onScan($list)")
            } catch (e: Exception) {
                message("Não foi possível buscar as músicas do celular")
            }
        }
    }

    private fun clean(value: String?) = if (value == null || value == "<unknown>") "" else value

    private fun serve(path: String): WebResourceResponse = try {
        if (path.startsWith("/media/")) {
            val uri = ContentUris.withAppendedId(
                MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, path.substring(7).toLong()
            )
            WebResourceResponse(
                contentResolver.getType(uri) ?: "audio/mpeg", null, contentResolver.openInputStream(uri)
            )
        } else {
            val name = path.removePrefix("/")
            val type = when (name.substringAfterLast('.')) {
                "html" -> "text/html"
                "js" -> "application/javascript"
                "css" -> "text/css"
                "png" -> "image/png"
                else -> "application/json"
            }
            WebResourceResponse(type, "UTF-8", assets.open(name))
        }
    } catch (e: Exception) {
        WebResourceResponse("text/plain", "UTF-8", ByteArrayInputStream(ByteArray(0))).apply {
            setStatusCodeAndReasonPhrase(404, "Not Found")
        }
    }

    fun js(code: String) = runOnUiThread { web?.evaluateJavascript(code, null) }

    private fun message(text: String) = js("window.BTX&&BTX.onMessage(${JSONObject.quote(text)})")

    private fun openExternal(uri: Uri) {
        if (uri.scheme != "https") return
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (e: Exception) {
            message("Nenhum navegador encontrado")
        }
    }

    private fun readAuth(intent: Intent?) {
        val uri = intent?.data ?: return
        val query = uri.encodedQuery ?: return
        if (uri.scheme == "btxmusic") pendingAuth = "?$query"
    }

    private fun deliverAuth() {
        val auth = pendingAuth ?: return
        if (!pageReady) return
        js("window.BTX&&BTX.onAuth(${JSONObject.quote(auth)})")
        pendingAuth = null
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        readAuth(intent)
        deliverAuth()
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != REQ_FILES) return
        val callback = fileCallback ?: return
        var picked: Array<Uri>? = null
        if (resultCode == RESULT_OK && data != null) {
            val clip = data.clipData
            picked = if (clip != null) Array(clip.itemCount) { clip.getItemAt(it).uri }
            else data.data?.let { arrayOf(it) }
        }
        callback.onReceiveValue(picked)
        fileCallback = null
    }

    override fun onRequestPermissionsResult(code: Int, permissions: Array<out String>, results: IntArray) {
        if (code != REQ_AUDIO) return
        if (results.isNotEmpty() && results[0] == PackageManager.PERMISSION_GRANTED) scan()
        else message("Permita o acesso a músicas nas configurações do Android")
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        web?.evaluateJavascript("!!(window.BTX&&BTX.back())") {
            if (it != "true") moveTaskToBack(true)
        }
    }

    override fun onDestroy() {
        stopService(Intent(this, PlaybackService::class.java))
        web?.destroy()
        web = null
        instance = null
        super.onDestroy()
    }
}
