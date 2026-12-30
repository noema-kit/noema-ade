//! Keeping the door: what Settings asks of it, pairing a phone by the code
//! last shown, and telling whether a token is a paired phone's.

use std::{
    net::IpAddr,
    time::{Instant, SystemTime},
};

use anyhow::{Context, Result, ensure};

use super::Ade;
use crate::{
    door::{self, Offer, Offered, Request, State, Wanted},
    model::session::unix_seconds,
    store::Phone,
};

impl Ade {
    /// Answers what Settings asks of the door, with how it then stands.
    pub fn door(&self, request: Request) -> Result<State> {
        let addresses = door::addresses();
        let mut phone = self.kept_phone()?;
        match request {
            Request::Get => {}
            Request::Set { on, listen, port, link } => {
                // A door that stays shut may yet have no address chosen.
                let (listen, link) = if on || !listen.is_empty() {
                    door::checked(&listen, link, &addresses)?
                } else {
                    (listen, link)
                };
                phone = Phone { on, listen, port: port.unwrap_or(phone.port), link, ..phone };
                self.keep_phone(&phone)?;
                // A code shown for another address would lead nowhere.
                *self.offer.lock() = None;
            }
            Request::Offer => {
                ensure!(phone.on, "Turn phone access on first");
                *self.offer.lock() = Some(Offer::new(Instant::now()));
            }
            Request::Rename { device, name } => {
                let kept = phone.devices.iter_mut().find(|kept| kept.id == device);
                kept.context("That phone is no longer paired")?.name = door::named(&name);
                self.keep_phone(&phone)?;
            }
            Request::Remove { device } => {
                phone.devices.retain(|kept| kept.id != device);
                self.keep_phone(&phone)?;
            }
        }
        let offer = match &*self.offer.lock() {
            Some(offer) => offered(&phone, offer)?,
            None => None,
        };
        Ok(State {
            on: phone.on,
            port: phone.port(),
            listen: phone.listen,
            link: phone.link,
            devices: phone.devices.into_iter().map(Into::into).collect(),
            addresses,
            offer,
            trouble: None,
        })
    }

    /// Where the door is to listen, while Settings has it open.
    pub fn door_wanted(&self) -> Result<Option<Wanted>> {
        self.kept_phone()?.wanted()
    }

    /// Whether `token` is a paired phone's. Its use is noted, to within the hour.
    pub fn admits(&self, token: &str) -> bool {
        let Ok(mut phone) = self.kept_phone() else { return false };
        let Some(noted) = phone.admit(token, unix_seconds(SystemTime::now())) else { return false };
        // A use that could not be written down is a use all the same.
        if noted {
            let _ = self.keep_phone(&phone);
        }
        true
    }

    /// Pairs a phone that shows the code last offered, which is then good no
    /// more, and answers the token it passes by from now on, in place of the
    /// one it passed by before. It is named as the tailnet knows the device
    /// at `from`, else as it called itself.
    pub(super) fn pair(
        &self,
        code: &str,
        name: &str,
        was: Option<&str>,
        from: Option<IpAddr>,
    ) -> Result<String> {
        let good = |offer: &mut Offer| offer.takes(code, Instant::now());
        ensure!(
            self.offer.lock().take_if(good).is_some(),
            "That code is no longer good. Show a new one in Settings › Phone on the Mac"
        );
        let known = from.and_then(door::known_as);
        let mut phone = self.kept_phone()?;
        let name = known.as_deref().unwrap_or(name);
        let token = phone.pair(name, was, unix_seconds(SystemTime::now()));
        self.keep_phone(&phone).context("The phone could not be kept")?;
        Ok(token)
    }

    fn kept_phone(&self) -> Result<Phone> {
        self.map.lock().store().phone()
    }

    fn keep_phone(&self, phone: &Phone) -> Result<()> {
        self.map.lock().store().set_phone(phone)
    }
}

/// A code as the person is shown it, while it is good: the link a phone
/// opens, and its picture.
fn offered(phone: &Phone, offer: &Offer) -> Result<Option<Offered>> {
    let Some(left) = offer.left(Instant::now()) else { return Ok(None) };
    let link = format!("{}/#pair={}", phone.address(), offer.code);
    let until = unix_seconds(SystemTime::now() + left);
    Ok(Some(Offered { picture: door::picture(&link)?, link, until }))
}
