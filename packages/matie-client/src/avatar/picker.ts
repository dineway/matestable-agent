import { isDefaultAvatarSource, DEFAULT_MATIE_AVATAR } from "@matestable/matie-contracts/avatar";

import type { AvatarChoice, AvatarPickerSettings } from "@matestable/matie-contracts/avatar-settings";
export type { AvatarChoice, AvatarPickerSettings, PersonalAvatarView } from "@matestable/matie-contracts/avatar-settings";
export function avatarChoices(saved: AvatarPickerSettings, library: AvatarChoice[]) {
 return [{ id: "default", name: "Shadebird", image: DEFAULT_MATIE_AVATAR }, ...library.filter(item => !isDefaultAvatarSource(item.image.src)),
  ...(saved.illustration?.src && !library.some(item => item.image.src === saved.illustration?.src) ? [{ id: "illustration", name: "Latest illustration", image: saved.illustration }] : [])];
}
