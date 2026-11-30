package com.btx.music

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PodcastTest {
    private val feed = """<?xml version="1.0" encoding="UTF-8"?>
        <rss xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel><title>Show</title>
        <item><title>NerdCast 1058 - Colecionadores &amp; Adultos</title><itunes:title>Outro</itunes:title>
          <pubDate>Fri, 27 Nov 2026 19:32:00 -0000</pubDate>
          <enclosure url="http://host.test/a.mp3?x=1" type="audio/mpeg"/><itunes:duration>5887</itunes:duration></item>
        <item><title>Sem áudio</title></item>
        <item><title><![CDATA[Segundo]]></title><enclosure url="https://host.test/b.mp3"/></item>
        </channel></rss>"""

    @Test
    fun readsFeed() {
        val list = Podcast.feed(feed.byteInputStream())
        assertEquals(2, list.size)
        assertEquals("NerdCast 1058 - Colecionadores & Adultos", list[0].title)
        assertEquals("https://host.test/a.mp3?x=1", list[0].url)
        assertEquals("5887", list[0].duration)
        assertEquals("Segundo", list[1].title)
        assertEquals(1, Podcast.feed(feed.byteInputStream(), 1).size)
    }

    @Test
    fun readsEpisodePage() {
        val mp3 = "https://nerdcast.jovemnerd.com.br/nerdcast_402_sistema_solar.mp3"
        val html = """<meta property="og:title" content="O Sistema Solar - NerdCast - Jovem Nerd">
            <a href="https://jovemnerd.com.br/api/download?file=$mp3">x</a>"""
        assertEquals(mp3, Podcast.page(html)?.url)
        assertEquals("O Sistema Solar - NerdCast - Jovem Nerd", Podcast.page(html)?.title)
        assertEquals(mp3, Podcast.page("""{"audio":"${mp3.replace("/", "\\/")}"}""")?.url)
        assertEquals(mp3, Podcast.page("file=https%3A%2F%2Fnerdcast.jovemnerd.com.br%2Fnerdcast_402_sistema_solar.mp3")?.url)
        assertNull(Podcast.page("<html><title>Nada</title></html>"))
    }

    @Test
    fun namesAndAddresses() {
        assertTrue(Podcast.isAudio("https://a.test/e.mp3?u=1"))
        assertFalse(Podcast.isAudio("https://www.youtube.com/watch?v=a.mp3"))
        assertEquals("A B.mp3", Podcast.fileName("A/B", "https://a.test/e.mp3?u=1"))
        assertEquals("e 1.mp3", Podcast.fileName("", "https://a.test/e%201.mp3"))
    }
}
