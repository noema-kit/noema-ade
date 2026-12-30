//! The door paired phones come in by: where it listens, which phones may
//! pass, and how one is paired.
//!
//! Settings opens and shuts it, and [`Ade::door`](crate::Ade::door) answers
//! what Settings asks. Whoever serves the phone's page, the window or a test,
//! reads from [`Ade::door_wanted`](crate::Ade::door_wanted) where to listen
//! and asks [`Ade::admits`](crate::Ade::admits) of each request's token. A
//! phone is paired by a code shown once on the Mac, as a link and as a
//! picture of it to scan: the phone trades the code for a token of its own,
//! which the store keeps until the person removes the phone.

use std::{
    net::{IpAddr, Ipv4Addr},
    time::{Duration, Instant},
};

use anyhow::{Context, Result, ensure};
use qrcode::{QrCode, render::svg};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sysinfo::Networks;
use uuid::Uuid;

use crate::{
    agent::program,
    store::{Device, Phone},
    usage::limits::run,
};

/// The port the door listens on unless Settings names another.
pub const PORT: u16 = 4271;
/// How long a code to pair with is good.
const OFFERED_FOR: Duration = Duration::from_mins(10);
/// How often at most a phone's last use is written down, in seconds.
const SEEN_EVERY: i64 = 3600;
/// The longest name kept for a phone, in characters.
const NAME_MOST: usize = 40;
/// Names the Tailscale command in tests.
const TAILSCALE: &str = "NOEMA_ADE_TAILSCALE";

/// What Settings asks of the door.
#[derive(Debug, Deserialize)]
#[serde(tag = "command", content = "args", rename_all = "snake_case")]
pub enum Request {
    /// How it stands.
    Get,
    /// Opens or shuts it, and says where it listens: `listen` is one of this
    /// machine's addresses, or 127.0.0.1 with the `link` a proxy in front
    /// serves.
    Set {
        on: bool,
        listen: String,
        #[serde(default)]
        port: Option<u16>,
        #[serde(default)]
        link: Option<String>,
    },
    /// A new code to pair a phone with, in place of the last.
    Offer,
    /// Names a paired phone as the person tells it apart.
    Rename { device: u32, name: String },
    /// Forgets a paired phone, which then passes no more.
    Remove { device: u32 },
}

/// How the door stands, as Settings shows it.
#[derive(Debug, Default, PartialEq, Eq, Serialize)]
pub struct State {
    pub on: bool,
    pub listen: String,
    pub port: u16,
    pub link: Option<String>,
    pub devices: Vec<Paired>,
    /// This machine's own addresses, to choose where to listen.
    pub addresses: Vec<Address>,
    /// The code to pair with, while one is good.
    pub offer: Option<Offered>,
    /// Why the door could not open, where it could not.
    pub trouble: Option<String>,
}

/// A paired phone, without what it shows to pass.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Paired {
    pub id: u32,
    pub name: String,
    pub paired: i64,
    pub seen: i64,
}

impl From<Device> for Paired {
    fn from(Device { id, name, paired, seen, .. }: Device) -> Self {
        Self { id, name, paired, seen }
    }
}

/// One of this machine's addresses, and what it is on.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Address {
    pub address: String,
    pub name: String,
}

/// A code to pair with, as the person is shown it.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Offered {
    /// The address a phone opens to pair.
    pub link: String,
    /// The same as a QR picture, in SVG.
    pub picture: String,
    /// When it stops being good, in Unix seconds.
    pub until: i64,
}

/// Where the door is to listen, and the hosts' names it answers to.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Wanted {
    pub listen: Ipv4Addr,
    pub port: u16,
    pub hosts: Vec<String>,
}

/// A code to pair a phone with, good once and for a while.
pub(crate) struct Offer {
    pub(crate) code: String,
    until: Instant,
}

impl Offer {
    /// A new code, offered at `now`.
    pub(crate) fn new(now: Instant) -> Self {
        Self { code: Uuid::new_v4().simple().to_string(), until: now + OFFERED_FOR }
    }

    /// How long it is still good for at `now`, if it is.
    pub(crate) fn left(&self, now: Instant) -> Option<Duration> {
        self.until.checked_duration_since(now).filter(|left| !left.is_zero())
    }

    /// Whether `code` is this one, compared as written, and still good.
    pub(crate) fn takes(&self, code: &str, now: Instant) -> bool {
        self.code == code && self.left(now).is_some()
    }
}

impl Phone {
    /// Pairs a phone that calls itself `name`, at `now` in Unix seconds, and
    /// answers the token it passes by. One that passed by `was` till now is
    /// the same phone paired again: it keeps its place and the name it has,
    /// and passes by the new token alone.
    pub(crate) fn pair(&mut self, name: &str, was: Option<&str>, now: i64) -> String {
        let token = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
        let kept = token.clone();
        if let Some(device) =
            self.devices.iter_mut().find(|device| Some(device.token.as_str()) == was)
        {
            (device.token, device.paired, device.seen) = (kept, now, now);
        } else {
            let id = self.devices.iter().map(|device| device.id).max().unwrap_or(0) + 1;
            self.devices.push(Device {
                id,
                name: named(name),
                token: kept,
                paired: now,
                seen: now,
            });
        }
        token
    }

    /// Whether `token` is a paired phone's, compared as written. A use an
    /// hour or more after the last one noted is noted, and `Some(true)` says
    /// there is that to keep.
    pub(crate) fn admit(&mut self, token: &str, now: i64) -> Option<bool> {
        let device = self.devices.iter_mut().find(|device| device.token == token)?;
        let noted = now - device.seen >= SEEN_EVERY;
        if noted {
            device.seen = now;
        }
        Some(noted)
    }

    pub(crate) fn port(&self) -> u16 {
        if self.port == 0 { PORT } else { self.port }
    }

    /// The address phones are given: the link, or the one listened on.
    pub(crate) fn address(&self) -> String {
        match &self.link {
            Some(link) => link.trim_end_matches('/').to_owned(),
            None => format!("http://{}:{}", self.listen, self.port()),
        }
    }

    /// Where the door listens and what it answers to, while it is open.
    pub(crate) fn wanted(&self) -> Result<Option<Wanted>> {
        if !self.on {
            return Ok(None);
        }
        let listen = self.listen.parse().context("Choose where phones reach this Mac")?;
        let port = self.port();
        let mut hosts = vec![format!("{listen}:{port}")];
        hosts.extend(self.link.as_deref().map(host_of));
        Ok(Some(Wanted { listen, port, hosts }))
    }
}

/// The host a link names, with its port where it names one.
fn host_of(link: &str) -> String {
    let named = link.split_once("://").map_or(link, |(_, rest)| rest);
    named.split('/').next().unwrap_or_default().to_owned()
}

/// What Settings may keep: an address of this machine or 127.0.0.1, and a
/// link that is a web address, where one is given.
pub(crate) fn checked(
    listen: &str,
    link: Option<String>,
    own: &[Address],
) -> Result<(String, Option<String>)> {
    let address: Ipv4Addr = listen.parse().context("Choose where phones reach this Mac")?;
    let here = address.is_loopback() || own.iter().any(|own| own.address == listen);
    ensure!(here, "This Mac has no address {listen}");
    let link = link.map(|link| link.trim().to_owned()).filter(|link| !link.is_empty());
    if let Some(link) = &link {
        let web = link.starts_with("https://") || link.starts_with("http://");
        ensure!(web && !host_of(link).is_empty(), "A link starts with https:// and names a host");
    }
    ensure!(link.is_some() || !address.is_loopback(), "Behind a proxy, give the link it serves");
    Ok((address.to_string(), link))
}

/// A phone's name as it is kept: what it called itself, cut short.
pub(crate) fn named(name: &str) -> String {
    let name: String = name.trim().chars().filter(|letter| !letter.is_control()).collect();
    if name.is_empty() { "Phone".into() } else { name.chars().take(NAME_MOST).collect() }
}

/// What the tailnet calls the device at `address`, as Tailscale's own list
/// names it, where this machine has its command and the address is one it
/// gives. A page cannot read the name of the device it shows on, so a phone
/// that comes another way goes by what its browser says of it.
pub(crate) fn known_as(address: IpAddr) -> Option<String> {
    if !tailnet(address) {
        return None;
    }
    let tailscale = program(TAILSCALE, "tailscale");
    computed_name(&run(&tailscale, &["whois", "--json", &address.to_string()], &[])?)
}

/// Whether `address` is of the range Tailscale gives its devices from,
/// 100.64.0.0/10: no other address is asked of it.
fn tailnet(address: IpAddr) -> bool {
    matches!(address, IpAddr::V4(address) if address.octets()[0] == 100 && address.octets()[1] & 0xc0 == 64)
}

/// The name of a device in what `tailscale whois --json` printed of it.
fn computed_name(told: &[u8]) -> Option<String> {
    let who: Value = serde_json::from_slice(told).ok()?;
    who["Node"]["ComputedName"].as_str().filter(|name| !name.trim().is_empty()).map(Into::into)
}

/// This machine's IPv4 addresses that another device could reach, each with
/// the interface it is on. Those of its network ports come first, before a
/// tunnel's, which a phone seldom reaches: the first is what a door not yet
/// placed is offered.
pub(crate) fn addresses() -> Vec<Address> {
    let Ok(networks) = Networks::new_with_refreshed_list() else { return Vec::new() };
    let mut found: Vec<Address> = networks
        .iter()
        .flat_map(|(name, network)| network.ip_networks().iter().map(move |ip| (name, ip.addr)))
        .filter_map(|(name, address)| match address {
            IpAddr::V4(address) if reachable(address) => Some(Address {
                address: address.to_string(),
                name: name.to_string_lossy().into_owned(),
            }),
            _ => None,
        })
        .collect();
    found.sort_by(|a, b| {
        (tunnel(&a.name), &a.name, &a.address).cmp(&(tunnel(&b.name), &b.name, &b.address))
    });
    found.dedup();
    found
}

/// Whether another device could reach `address`: not this machine alone, and
/// not one a network gave itself for want of another.
fn reachable(address: Ipv4Addr) -> bool {
    !address.is_loopback() && !address.is_link_local() && !address.is_unspecified()
}

/// Whether the interface called `name` is a tunnel some program made, as a
/// VPN's or a proxy's, and not a port of the machine: Ethernet and Wi-Fi are
/// `en` on a Mac, and `eth`, `en` or `wl` on Linux.
fn tunnel(name: &str) -> bool {
    !["en", "eth", "wl"].iter().any(|port| name.starts_with(port))
}

/// `link` as a QR picture: dark on light, as a phone's camera wants it,
/// whatever the theme.
pub(crate) fn picture(link: &str) -> Result<String> {
    let code = QrCode::new(link.as_bytes()).context("That link is too long for a code")?;
    Ok(code.render::<svg::Color>().min_dimensions(180, 180).quiet_zone(true).build())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn own() -> Vec<Address> {
        vec![Address { address: "192.168.1.20".into(), name: "en0".into() }]
    }

    #[test]
    fn the_door_listens_on_an_address_of_this_machine_or_behind_a_proxy_with_its_link() -> Result<()>
    {
        assert_eq!(checked("192.168.1.20", None, &own())?, ("192.168.1.20".into(), None));
        let behind = checked("127.0.0.1", Some(" https://mac.example.ts.net/ ".into()), &own())?;
        assert_eq!(behind, ("127.0.0.1".into(), Some("https://mac.example.ts.net/".into())));

        // Another machine's address, no address, a proxy with no link, and a link that is no web address.
        assert!(checked("10.0.0.9", None, &own()).is_err());
        assert!(checked("", None, &own()).is_err());
        assert!(checked("127.0.0.1", None, &own()).is_err());
        assert!(checked("127.0.0.1", Some("mac.example".into()), &own()).is_err());
        Ok(())
    }

    #[test]
    fn phones_are_given_the_link_or_the_address_listened_on_and_the_door_answers_to_both()
    -> Result<()> {
        let mut phone = Phone { on: true, listen: "192.168.1.20".into(), ..Phone::default() };
        assert_eq!(phone.address(), "http://192.168.1.20:4271");
        let wanted = phone.wanted()?.context("an open door listens")?;
        assert_eq!(
            (wanted.port, wanted.hosts.as_slice()),
            (PORT, ["192.168.1.20:4271".to_owned()].as_slice())
        );

        phone = Phone {
            on: true,
            listen: "127.0.0.1".into(),
            port: 4300,
            link: Some("https://mac.example.ts.net/".into()),
            ..Phone::default()
        };
        assert_eq!(phone.address(), "https://mac.example.ts.net");
        let wanted = phone.wanted()?.context("an open door listens")?;
        assert_eq!(wanted.hosts, ["127.0.0.1:4300", "mac.example.ts.net"]);

        // A shut door listens nowhere.
        phone.on = false;
        assert_eq!(phone.wanted()?, None);
        Ok(())
    }

    #[test]
    fn an_address_is_offered_where_another_device_could_reach_it_a_ports_before_a_tunnels() {
        assert!(
            reachable(Ipv4Addr::new(192, 168, 1, 20)) && reachable(Ipv4Addr::new(100, 70, 57, 70))
        );
        assert!(!reachable(Ipv4Addr::LOCALHOST) && !reachable(Ipv4Addr::new(169, 254, 3, 4)));
        assert!(!tunnel("en0") && !tunnel("eth0") && !tunnel("wlan0"));
        assert!(tunnel("utun100") && tunnel("bridge0") && tunnel("tailscale0"));
    }

    #[test]
    fn a_device_is_known_by_the_name_tailscale_tells_and_only_a_tailnets_address_is_asked_of() {
        let told = br#"{"Node":{"Name":"ipad163.tail0.ts.net.","ComputedName":"ipad163","Hostinfo":{"OS":"iOS"}},"UserProfile":{}}"#;
        assert_eq!(computed_name(told).as_deref(), Some("ipad163"));
        for told in [&b"peer not found"[..], br#"{"Node":{"ComputedName":" "}}"#, br#"{"Node":{}}"#]
        {
            assert_eq!(computed_name(told), None);
        }
        let asked = |address: [u8; 4]| tailnet(IpAddr::from(address));
        assert!(
            asked([100, 64, 0, 1]) && asked([100, 101, 102, 103]) && asked([100, 127, 255, 254])
        );
        assert!(!asked([100, 63, 0, 1]) && !asked([100, 128, 0, 1]) && !asked([192, 168, 1, 20]));
        assert!(
            !asked([127, 0, 0, 1])
                && !tailnet(IpAddr::from([0xfd7a, 0x115c, 0xa1e0, 0, 0, 0, 0, 1]))
        );
        // An address of no tailnet is known by no name, whatever this machine has installed.
        assert_eq!(known_as(IpAddr::from([192, 168, 1, 20])), None);
    }

    #[test]
    fn a_phone_is_named_as_it_called_itself_cut_short() {
        assert_eq!(named(" iPhone\n"), "iPhone");
        assert_eq!(named(""), "Phone");
        assert_eq!(named(&"x".repeat(90)).chars().count(), NAME_MOST);
    }

    #[test]
    fn a_code_pairs_while_it_is_good_and_no_other_does() {
        let now = Instant::now();
        let offer = Offer::new(now);
        assert!(offer.takes(&offer.code, now) && offer.code.len() == 32);
        assert!(!offer.takes("", now) && !offer.takes(&Offer::new(now).code, now));
        // Ten minutes on it is good no more.
        assert!(offer.takes(&offer.code, now + OFFERED_FOR / 2));
        assert!(
            !offer.takes(&offer.code, now + OFFERED_FOR) && offer.left(now + OFFERED_FOR).is_none()
        );
    }

    #[test]
    fn a_paired_phone_passes_by_its_token_until_it_is_removed() {
        let mut phone = Phone::default();
        let (first, second) = (phone.pair("iPhone", None, 1000), phone.pair("iPad", None, 1000));
        assert!(first.len() == 64 && first != second);
        assert_eq!(
            phone
                .devices
                .iter()
                .map(|device| (device.id, device.name.as_str()))
                .collect::<Vec<_>>(),
            [(1, "iPhone"), (2, "iPad")]
        );

        // Its use is written down once an hour at most.
        assert_eq!(phone.admit(&first, 1000 + SEEN_EVERY - 1), Some(false));
        assert_eq!(phone.admit(&first, 1000 + SEEN_EVERY), Some(true));
        assert_eq!((phone.devices[0].seen, phone.devices[1].seen), (1000 + SEEN_EVERY, 1000));
        // No other token passes, and none is taken for part of one.
        assert_eq!(phone.admit("", 2000), None);
        assert_eq!(phone.admit(&first[..63], 2000), None);

        // Paired again, a phone keeps its row and its name, and its old token passes no more.
        let (old, second) = (second.clone(), phone.pair("Renamed since", Some(&second), 3000));
        assert_eq!((phone.devices.len(), phone.devices[1].name.as_str()), (2, "iPad"));
        assert_eq!((phone.admit(&old, 3000), phone.admit(&second, 3000)), (None, Some(false)));
        // A token no phone holds pairs a new one.
        phone.pair("Stray", Some("nobody's"), 3000);
        assert_eq!(phone.devices.pop().map(|device| device.id), Some(3));

        phone.devices.retain(|device| device.id != 1);
        assert_eq!(phone.admit(&first, 2000), None);
        assert_eq!(phone.admit(&second, 2000), Some(false));
        // A phone paired after one was removed takes no number still in use.
        phone.pair("Again", None, 2000);
        assert_eq!(phone.devices.iter().map(|device| device.id).collect::<Vec<_>>(), [2, 3]);
    }

    #[test]
    fn a_link_is_drawn_as_a_picture_to_scan() -> Result<()> {
        let drawn = picture("http://192.168.1.20:4271/#pair=0123456789abcdef0123456789abcdef")?;
        assert!(drawn.starts_with("<?xml") && drawn.contains("<svg") && drawn.contains("<path"));
        Ok(())
    }
}
