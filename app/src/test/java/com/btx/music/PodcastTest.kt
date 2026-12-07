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
          <description>Lambda lambda lambda, nerds! Neste NerdCast, Alottoni, Max Valarezo, Sr. K e o convidado especialíssimo Sérgio Cantú relembram os filmes dos anos 90 e Tucano reclama.</description>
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
        assertEquals(listOf("Alottoni", "Max Valarezo", "Sr. K", "Sérgio Cantú"), list[0].people)
        assertTrue(list[1].people.isEmpty())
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

    @Test
    fun findsPeopleInDescriptions() {
        assertEquals(
            listOf("Alottoni", "Carlos Voltor", "Rex", "Azaghal", "Sérgio Cantú"),
            Podcast.people("Neste episódio, Alottoni, Carlos Voltor, Rex, Azaghal e o convidado especialíssimo Sérgio Cantú falam de X-Men.")
        )
        assertEquals(
            listOf("Alottoni", "Gaveta", "Eduardo Spohr", "Tucano", "Azaghal"),
            Podcast.people("Neste NerdCast, Alottoni, Gaveta, Eduardo Spohr, Tucano e Azaghal")
        )
        assertTrue(Podcast.people("Descubra como as marcas são licenciadas.").isEmpty())
    }

    @Test
    fun guessesThemesFromTitle() {
        assertEquals(listOf("Cinema", "Nostalgia"), Podcast.themes("Como Era Bom o Cinema dos Anos 90"))
        assertEquals(listOf("Séries"), Podcast.themes("A Casa do Dragão 3: série da HBO"))
        assertTrue(Podcast.themes("Eu Sou o Rocky").isEmpty())
    }

    @Test
    fun readsJovemNerdCatalog() {
        val json = """[
            {"id":1,"title":"O Sistema Solar &#8211; parte 1","episode":"402","product_name":"NerdCast",
             "published_at":"2014-03-07 06:00:00","duration":5400,"url":"https://jovemnerd.com.br/podcasts/nerdcast/402",
             "audio_high":"http://nerdcast.jovemnerd.com.br/nerdcast_402.mp3","audio_medium":null,
             "subject":"Ciências,MAIS POPULARES","guests":[{"id":274,"name":"Tucano"},{"id":2595,"name":"Eduardo Spohr"}]},
            {"id":2,"title":"Sem áudio","audio_high":"","guests":[]},
            {"id":3,"title":"Ensinando as máquinas","episode":"Oferecido por X","product_name":"Extra",
             "published_at":"2020-01-01 10:00:00","audio_high":null,"audio_low":"https://a.test/e.mp3",
             "subject":["Tecnologia"],"guests":null}
        ]"""
        val list = Podcast.catalog(json)
        assertEquals(2, list.size)
        val first = list[0]
        assertEquals("NerdCast 402 - O Sistema Solar – parte 1", first.title)
        assertEquals("https://nerdcast.jovemnerd.com.br/nerdcast_402.mp3", first.url)
        assertEquals("2014-03-07T06:00:00", first.date)
        assertEquals("5400", first.duration)
        assertEquals(listOf("Tucano", "Eduardo Spohr"), first.people)
        assertEquals(listOf("Ciências"), first.themes)
        assertTrue(first.popular)
        assertEquals("NerdCast", first.show)
        assertEquals("https://jovemnerd.com.br/podcasts/nerdcast/402", first.page)
        assertEquals("Extra - Ensinando as máquinas", list[1].title)
        assertEquals("https://a.test/e.mp3", list[1].url)
        assertEquals(listOf("Tecnologia"), list[1].themes)
        assertFalse(list[1].popular)
        assertTrue(list[1].people.isEmpty())
    }
}
