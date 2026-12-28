"use server";

import { createOrganizationAction, setOrganizationListedAction, uploadOrganizationImageAction } from "./actions";
import { bulkUpdatePlayersAction, createPlayerAction, setPlayerArchivedAction, setPlayerInjuryAction, uploadPlayerPhotoAction } from "./players/actions";
import { createMatchAction } from "./matches/new/actions";
import { formActionResult } from "@/lib/form-action-result";

export async function createPlayerFormAction(data: FormData) { return formActionResult(createPlayerAction, data, "/admin/players"); }
export async function updatePlayersFormAction(data: FormData) { return formActionResult(bulkUpdatePlayersAction, data, "/admin/players"); }
export async function uploadPlayerPhotoFormAction(data: FormData) { return formActionResult(uploadPlayerPhotoAction, data, "/admin/players"); }
export async function setPlayerInjuryFormAction(data: FormData) { return formActionResult(setPlayerInjuryAction, data, "/admin/players"); }
export async function setPlayerArchivedFormAction(data: FormData) { return formActionResult(setPlayerArchivedAction, data, "/admin/players"); }
export async function createMatchFormAction(data: FormData) { return formActionResult(createMatchAction, data, "/admin/matches/new"); }
export async function uploadOrganizationImageFormAction(data: FormData) { return formActionResult(uploadOrganizationImageAction, data, "/admin"); }
export async function createOrganizationFormAction(data: FormData) { return formActionResult(createOrganizationAction, data, "/admin"); }
export async function setOrganizationListedFormAction(data: FormData) { return formActionResult(setOrganizationListedAction, data, "/admin"); }
