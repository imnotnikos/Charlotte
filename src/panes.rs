//! Where the two panes of the split view go. Everything here is in physical pixels.

/// Smallest pane, in CSS pixels.
pub const MIN_WIDTH: f64 = 320.0;
/// Space between the panes, which is also the handle to drag.
const GAP: f64 = 8.0;
/// Room around each pane for the line that marks the active one.
const LINE: f64 = 2.0;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Area {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

pub struct Split {
    /// The tabs on the left and right.
    pub tabs: [u32; 2],
    /// How much of the width the left pane gets.
    pub ratio: f64,
}

impl Area {
    pub fn grow(self, by: i32) -> Self {
        Self { x: self.x - by, y: self.y - by, width: self.width + 2 * by, height: self.height + 2 * by }
    }
}

pub fn line(scale: f64) -> i32 {
    (LINE * scale).round() as i32
}

/// Splits an area in two. In a window too narrow for two panes, both get half.
pub fn split(area: Area, ratio: f64, scale: f64) -> [Area; 2] {
    let (gap, line) = ((GAP * scale).round() as i32, line(scale));
    let room = (area.width - gap).max(0);
    let min = ((MIN_WIDTH * scale).ceil() as i32 + 2 * line).min(room / 2);
    let left = ((f64::from(room) * ratio).round() as i32).clamp(min, room - min);
    let pane = |x, width: i32| Area {
        x: x + line,
        y: area.y + line,
        width: (width - 2 * line).max(0),
        height: (area.height - 2 * line).max(0),
    };
    [pane(area.x, left), pane(area.x + left + gap, room - left)]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits() {
        let area = Area { x: 0, y: 80, width: 1208, height: 700 };
        let [left, right] = split(area, 0.5, 1.0);
        assert_eq!(left, Area { x: 2, y: 82, width: 596, height: 696 });
        assert_eq!(right, Area { x: 610, y: 82, width: 596, height: 696 });
        // Neither pane gets narrower than the minimum, however far the divider is dragged.
        assert_eq!(split(area, 0.0, 1.0)[0].width, 320);
        assert_eq!(split(area, 1.0, 1.0)[1].width, 320);
        // Too narrow for both.
        let [left, right] = split(Area { width: 400, ..area }, 0.9, 1.0);
        assert_eq!(left.width, right.width);
        assert!(split(Area::default(), 0.5, 1.25).iter().all(|a| a.width == 0 && a.height == 0));
    }
}
