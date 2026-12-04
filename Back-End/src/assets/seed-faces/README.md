# Seed portraits

Profile pictures for the seeded demo profiles (`src/utils/seeder.ts`).

Every face here is **generated**: they come from thispersondoesnotexist.com (StyleGAN), so
none of them is a real person. They were picked by hand: adults only, no visible artifacts.

File names say who each face can be given to: `<gender>-<age band>-<n>.jpg`

- gender: `w` woman, `m` man, `x` androgynous (used first for the "other" gender)
- age band: `y` 18-29, `m` 30-44, `o` 45 and over

The seeder picks a face of the profile's gender and age band, cycling through the files so
neighbouring profiles rarely share a face. Without this folder it falls back to generated PNG
avatars. Files are 480x600 JPEG (4:5, the card's shape).
