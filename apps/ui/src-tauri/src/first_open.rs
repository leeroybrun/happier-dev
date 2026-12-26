//! The opening's reveal choice is made at main's first content, using the events already received.

#[cfg(desktop)]
mod presentation;
#[cfg(desktop)]
pub(crate) use presentation::*;

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum Candidate {
    Overlay,
    InApp,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
enum Handoff {
    Preparing { play: bool, subscribed: bool, ready: bool },
    Playing,
    Swapped,
    #[default]
    Closed,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum FirstContent {
    Reveal,
    PlayOverlay,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(desktop, derive(serde::Serialize))]
#[cfg_attr(desktop, serde(rename_all = "kebab-case"))]
enum Settlement {
    Completed,
    Fallback,
    Interrupted,
}

impl Handoff {
    fn prepare() -> Self {
        Self::Preparing { play: false, subscribed: false, ready: false }
    }

    /// Release preparation by event when main admits an already subscribed shell.
    fn decide(&mut self, play_overlay: bool) -> bool {
        let Self::Preparing { play, subscribed, .. } = self else { return false };
        if !play_overlay {
            *self = Self::Closed;
            return false;
        }
        let notify = !*play && *subscribed;
        *play = true;
        notify
    }

    /// Replay the admitted preparation in the reply if the shell subscribes later.
    fn subscribe(&mut self) -> bool {
        let Self::Preparing { play, subscribed, .. } = self else { return false };
        *subscribed = true;
        *play
    }

    fn overlay_ready(&mut self) {
        if let Self::Preparing { play: true, ready, .. } = self {
            *ready = true;
        }
    }

    fn first_content(&mut self, has_welcome: bool, launch_has_focus: impl FnOnce() -> bool) -> FirstContent {
        if has_welcome && matches!(*self, Self::Preparing { play: true, ready: true, .. }) && launch_has_focus() {
            *self = Self::Playing;
            FirstContent::PlayOverlay
        } else {
            *self = Self::Closed;
            FirstContent::Reveal
        }
    }

    fn swap(&mut self) -> bool {
        if *self != Self::Playing { return false; }
        *self = Self::Swapped;
        true
    }

    fn close(&mut self) -> bool {
        std::mem::replace(self, Self::Closed) == Self::Playing
    }

    /// Main is still hidden: the next close, overlay teardown or launch reveals it again.
    fn reveal_failed(&mut self) -> Settlement {
        *self = Self::Playing;
        Settlement::Fallback
    }

    fn dismiss(&mut self, outcome: Settlement) -> Option<Settlement> {
        self.close().then_some(outcome)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_painted_overlay_without_a_welcome_reveals_main_immediately() {
        let mut handoff = Handoff::prepare();
        handoff.decide(true);
        handoff.overlay_ready();
        assert_eq!(handoff.first_content(false, || panic!("no replica can be presented")), FirstContent::Reveal);
        assert!(!handoff.swap());
    }

    #[test]
    fn ready_overlay_owns_the_foreground_until_a_single_swap() {
        let mut handoff = Handoff::prepare();
        handoff.decide(true);
        handoff.overlay_ready();
        assert_eq!(handoff.first_content(true, || true), FirstContent::PlayOverlay);
        assert!(handoff.swap());
        assert!(!handoff.swap());
        assert!(!handoff.close());
    }

    #[test]
    fn main_content_reveals_immediately_and_discards_late_readiness() {
        let mut handoff = Handoff::prepare();
        handoff.decide(true);
        assert_eq!(handoff.first_content(true, || panic!("unready overlay needs no activation check")), FirstContent::Reveal);
        handoff.overlay_ready();
        assert_eq!(handoff, Handoff::Closed);
        assert!(!handoff.swap());
    }

    #[test]
    fn a_draw_before_main_admits_the_presenter_does_not_authorize_play() {
        let mut handoff = Handoff::prepare();
        handoff.overlay_ready();
        handoff.decide(true);
        assert_eq!(handoff.first_content(true, || true), FirstContent::Reveal);
    }

    #[test]
    fn preparation_is_delivered_after_both_admission_and_subscription() {
        let mut shell_first = Handoff::prepare();
        assert!(!shell_first.subscribe());
        assert!(shell_first.decide(true));
        assert!(!shell_first.decide(true));

        let mut decision_first = Handoff::prepare();
        assert!(!decision_first.decide(true));
        assert!(decision_first.subscribe());

        let mut rejected = Handoff::prepare();
        assert!(!rejected.subscribe());
        assert!(!rejected.decide(false));
        assert!(!rejected.subscribe());
    }

    #[test]
    fn a_ready_presenter_cannot_start_on_a_background_launch() {
        let mut background = Handoff::prepare();
        background.decide(true);
        background.overlay_ready();
        assert_eq!(background.first_content(true, || false), FirstContent::Reveal);
    }

    #[test]
    fn reduced_motion_or_in_app_routes_close_the_prepared_overlay() {
        let mut handoff = Handoff::prepare();
        handoff.decide(false);
        handoff.decide(true);
        assert_eq!(handoff, Handoff::Closed);
    }

    #[test]
    fn interrupted_playing_reveals_whereas_destroy_after_swap_does_not() {
        let mut handoff = Handoff::prepare();
        handoff.decide(true);
        handoff.overlay_ready();
        assert_eq!(handoff.first_content(true, || true), FirstContent::PlayOverlay);
        assert!(handoff.close());
        assert!(!handoff.close());
    }

    #[test]
    fn swap_and_interruption_settle_only_the_opening_that_owns_main() {
        let mut handoff = Handoff::prepare();
        handoff.decide(true);
        handoff.overlay_ready();
        assert_eq!(handoff.first_content(true, || true), FirstContent::PlayOverlay);
        assert!(handoff.swap());
        assert_eq!(handoff.dismiss(Settlement::Interrupted), None);

        let mut handoff = Handoff::Playing;
        assert_eq!(handoff.dismiss(Settlement::Interrupted), Some(Settlement::Interrupted));
        assert!(!handoff.swap());
    }

    #[test]
    fn a_failed_reveal_leaves_main_for_the_next_close_or_request() {
        let mut swapped = Handoff::Playing;
        assert!(swapped.swap());
        assert_eq!(swapped.reveal_failed(), Settlement::Fallback);
        assert_eq!(swapped.dismiss(Settlement::Interrupted), Some(Settlement::Interrupted));

        let mut dismissed = Handoff::Playing;
        assert!(dismissed.close());
        assert_eq!(dismissed.reveal_failed(), Settlement::Fallback);
        assert!(dismissed.close());
        assert!(!dismissed.close());
    }
}
