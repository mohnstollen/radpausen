import com.onthegomap.planetiler.FeatureCollector;
import com.onthegomap.planetiler.FeatureMerge;
import com.onthegomap.planetiler.Planetiler;
import com.onthegomap.planetiler.Profile;
import com.onthegomap.planetiler.VectorTile;
import com.onthegomap.planetiler.config.Arguments;
import com.onthegomap.planetiler.reader.SourceFeature;
import com.onthegomap.planetiler.reader.osm.OsmElement;
import com.onthegomap.planetiler.reader.osm.OsmRelationInfo;
import java.nio.file.Path;
import java.util.List;

/**
 * Markierte Wander- und Radrouten für die Offline-Karten der Radpausen-App.
 *
 * <p>Das OpenMapTiles-Schema der Grundkarte kennt keine Routen-Relationen. Dieses Profil baut aus
 * demselben OSM-Auszug zwei zusätzliche Ebenen, die scripts/build_karten.py in die Kacheln der
 * Grundkarte einfügt (die Ebenen einer Vektorkachel lassen sich einfach aneinanderhängen):
 *
 * <ul>
 *   <li>{@code wanderroute}: Wege in Relationen route=hiking|foot</li>
 *   <li>{@code radroute}: Wege in Relationen route=bicycle|mtb</li>
 * </ul>
 *
 * <p>Attribute je Linie (eine Linie je Weg und Route, gleiche Nachbarn werden zusammengefügt):
 * {@code rang} 1 international, 2 national, 3 regional, 4 lokal (aus network=iwn/nwn/rwn/lwn bzw.
 * icn/ncn/rcn/lcn); {@code ref} und {@code name} ab Zoom 11; Wanderrouten {@code osmc}
 * (osmc:symbol, die Wegmarkierung) und {@code farbe} (colour) ab Zoom 12; Radrouten {@code mtb}=1 für
 * route=mtb. Geplante und aufgegebene Routen (state=proposed, disused …) fehlen.
 *
 * <p>Aufruf (wie im Workflow .github/workflows/karten.yml, Planetiler 0.11 mit Java 25):
 * {@code java -cp planetiler.jar scripts/Routen.java --osm-path=osm.pbf --output=routen.pmtiles}
 *
 * <p>Vorlage: das Beispiel BikeRouteOverlay von Planetiler.
 */
public class Routen implements Profile {

  /** Was von einer Routen-Relation für den zweiten Durchgang gebraucht wird (bleibt im Speicher). */
  private record Route(
    @Override long id, boolean wandern, int rang, String ref, String name, String osmc, String farbe, boolean mtb
  ) implements OsmRelationInfo {}

  /** network=… → Rang; ohne Angabe lokal */
  static int rang(String network) {
    if (network == null || network.length() < 3) {
      return 4;
    }
    return switch (network.charAt(0)) {
      case 'i' -> 1;
      case 'n' -> 2;
      case 'r' -> 3;
      default -> 4;
    };
  }

  /** Ab dieser Zoomstufe (Kachelzoom) erscheint eine Route: Fernwege früh, lokale Wege spät */
  static int abZoom(int rang) {
    return switch (rang) {
      case 1, 2 -> 5;
      case 3 -> 8;
      default -> 10;
    };
  }

  static String kurz(String s, int max) {
    if (s == null || s.isBlank()) {
      return null;
    }
    s = s.strip();
    return s.length() > max ? s.substring(0, max) : s;
  }

  @Override
  public List<OsmRelationInfo> preprocessOsmRelation(OsmElement.Relation r) {
    if (!r.hasTag("type", "route") || r.hasTag("state", "proposed", "disused", "abandoned", "construction")) {
      return null;
    }
    boolean wandern = r.hasTag("route", "hiking", "foot");
    boolean rad = r.hasTag("route", "bicycle", "mtb");
    if (!wandern && !rad) {
      return null;
    }
    String network = r.getString("network");
    // Knotenpunktnetze (network:type=node_network) haben als ref die Knoten, z. B. „12-34“ – das ist
    // keine Routennummer, die man auf der Karte sucht
    String ref = r.hasTag("network:type", "node_network") ? null : kurz(r.getString("ref"), 20);
    return List.of(new Route(r.id(), wandern, rang(network), ref, kurz(r.getString("name"), 80),
      wandern ? kurz(r.getString("osmc:symbol"), 60) : null, wandern ? kurz(r.getString("colour"), 20) : null,
      r.hasTag("route", "mtb")));
  }

  @Override
  public void processFeature(SourceFeature f, FeatureCollector features) {
    if (!f.canBeLine()) {
      return;
    }
    for (var m : f.relationInfo(Route.class)) {
      Route r = m.relation();
      var l = features.line(r.wandern ? "wanderroute" : "radroute")
        .setZoomRange(abZoom(r.rang), 14)
        // kurze Stücke nicht verwerfen, sie werden in postProcessLayerFeatures zusammengefügt
        .setMinPixelSize(0)
        .setAttr("rang", r.rang)
        .setAttrWithMinzoom("ref", r.ref, 11)
        .setAttrWithMinzoom("name", r.name, 11);
      if (r.wandern) {
        l.setAttrWithMinzoom("osmc", r.osmc, 12).setAttrWithMinzoom("farbe", r.farbe, 12);
      } else if (r.mtb) {
        l.setAttr("mtb", 1);
      }
    }
  }

  @Override
  public List<VectorTile.Feature> postProcessLayerFeatures(String layer, int zoom, List<VectorTile.Feature> items) {
    // Linien mit gleichen Attributen, die sich an den Enden berühren, zusammenfügen; danach kürzer
    // als 0,5 Pixel weg, auf 0,1 Pixel vereinfachen, mehr als 4 Pixel außerhalb der Kachel abschneiden
    return FeatureMerge.mergeLineStrings(items, 0.5, 0.1, 4);
  }

  @Override
  public String name() {
    return "Radpausen Routen";
  }

  @Override
  public String description() {
    return "Markierte Wander- und Radrouten (Ebenen wanderroute, radroute)";
  }

  @Override
  public boolean isOverlay() {
    return true;
  }

  @Override
  public String attribution() {
    return "<a href=\"https://www.openstreetmap.org/copyright\">© OpenStreetMap-Mitwirkende</a>";
  }

  public static void main(String[] args) throws Exception {
    Planetiler.create(Arguments.fromArgsOrConfigFile(args))
      .setProfile(new Routen())
      .addOsmSource("osm", Path.of("osm.pbf"))
      .overwriteOutput(Path.of("routen.pmtiles"))
      .run();
  }
}
