Prepared two landing-page hero concepts and two deployment calls for v2.4:

```decision
## A · Hero layout [Design]
Compare the two above-the-fold variants before we build the responsive CSS.

- (*) A1: Split hero — value prop left, live preview right
  ![Split hero](mockups/hero-split.svg)
  + Product visible immediately above the fold
  - Tighter headline width on smaller laptops
- ( ) A2: Centered minimal — large headline over full-width shot
  ![Centered minimal](mockups/hero-centered.svg)
  + Strongest headline hierarchy and symmetry
  - Preview sits lower on 13" screens
```

```decision
## B · Database migration window [Due Dec 23]
The new index adds ~20 seconds of table lock on primary.

- (*) B1: Run tonight at 02:00 UTC
  + Lowest traffic window (< 12 req/s)
  - Unattended unless on-call watches
- ( ) B2: Run during morning standup
  + Full team online to monitor
  - Brief write pause for EU users
```
