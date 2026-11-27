"use server";

import { z } from "zod";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { sendDossierConfirmationEmail } from "@/lib/email";
import {
  CANDIDATE_PHOTO_BUCKET,
  candidateThumbnailPath,
  createCandidateThumbnail,
} from "@/lib/candidate-photo";

const REQUIRED_MESSAGE = "Ce champ est requis";

const requiredText = (maxLength: number) =>
  z.string({ message: REQUIRED_MESSAGE }).trim().min(1, REQUIRED_MESSAGE).max(maxLength);

// An empty value converts to 0, so presence is checked before converting.
const requiredInteger = (min: number, max = Number.MAX_SAFE_INTEGER) =>
  requiredText(20).transform(Number).pipe(z.number().int().min(min).max(max));

const dossierSchema = z.object({
  firstName: z.string().trim().min(1, "Le prénom est requis"),
  lastName: z.string().trim().min(1, "Le nom est requis"),
  gender: z.enum(["homme", "femme"], { message: "Merci de préciser le genre" }),
  birthDate: requiredText(10),
  country: requiredText(120),
  city: requiredText(120),
  email: z.string().trim().email("Adresse email invalide"),
  phone: z.string().trim().min(6, "Numéro de téléphone invalide"),
  yearsInCountry: requiredInteger(0),
  maritalStatus: z.enum(["celibataire", "divorce", "veuf"], { message: REQUIRED_MESSAGE }),
  childrenCount: requiredInteger(0),
  tribe: requiredText(120),
  religion: requiredText(120),
  heightCm: requiredInteger(100, 230),
  occupation: requiredText(120),
  singleDuration: requiredText(120),
  hobbies: requiredText(2000),
  personality: requiredText(2000),
  searchAgeRange: requiredText(40),
  searchMaritalStatus: z
    .array(z.enum(["celibataire", "divorce", "veuf"]))
    .min(1, REQUIRED_MESSAGE),
  searchMaxChildren: requiredInteger(0),
  searchHeightRange: requiredText(40),
  searchTribe: requiredText(120),
  searchReligion: requiredText(120),
  searchBodyType: z
    .array(z.enum(["mince", "moyenne", "athletique", "embonpoint"]))
    .min(1, REQUIRED_MESSAGE),
  searchQualities: requiredText(2000),
  sensitiveDataConsent: z.literal(true, {
    message: "Le consentement pour vos données sensibles est requis",
  }),
});

export interface DossierFormState {
  status: "idle" | "success" | "error";
  message?: string;
  fieldErrors?: Record<string, string>;
  canBook?: boolean;
}

const MAX_PHOTO_SIZE = 1.5 * 1024 * 1024;
const ALLOWED_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];

async function uploadPhoto(
  supabase: ReturnType<typeof createServiceRoleClient>,
  file: File,
  label: string
): Promise<{ path?: string; error?: string }> {
  if (file.size > MAX_PHOTO_SIZE) {
    return { error: `La photo "${label}" est encore trop volumineuse après optimisation.` };
  }
  if (!ALLOWED_PHOTO_TYPES.includes(file.type)) {
    return { error: `Formats acceptés pour la photo "${label}" : JPG, PNG, WebP.` };
  }

  const extension = file.type.split("/")[1];
  const path = `${crypto.randomUUID()}-${label}.${extension}`;

  const { error } = await supabase.storage
    .from(CANDIDATE_PHOTO_BUCKET)
    .upload(path, file, { contentType: file.type });

  if (error) {
    console.error("uploadPhoto failed", error);
    return { error: `L'envoi de la photo "${label}" a échoué.` };
  }

  try {
    const thumbnail = await createCandidateThumbnail(await file.arrayBuffer());
    const { error: thumbnailError } = await supabase.storage
      .from(CANDIDATE_PHOTO_BUCKET)
      .upload(candidateThumbnailPath(path), thumbnail, {
        contentType: "image/webp",
        cacheControl: "31536000",
        upsert: true,
      });
    if (thumbnailError) console.error("uploadPhoto: thumbnail upload failed", thumbnailError);
  } catch (thumbnailError) {
    console.error("uploadPhoto: thumbnail generation failed", thumbnailError);
  }

  return { path };
}

export async function submitDossierCandidature(
  _prevState: DossierFormState,
  formData: FormData
): Promise<DossierFormState> {
  const parsed = dossierSchema.safeParse({
    firstName: formData.get("firstName"),
    lastName: formData.get("lastName"),
    gender: formData.get("gender"),
    birthDate: formData.get("birthDate"),
    country: formData.get("country"),
    city: formData.get("city"),
    email: formData.get("email"),
    phone: formData.get("phone"),
    yearsInCountry: formData.get("yearsInCountry"),
    maritalStatus: formData.get("maritalStatus"),
    childrenCount: formData.get("childrenCount"),
    tribe: formData.get("tribe"),
    religion: formData.get("religion"),
    heightCm: formData.get("heightCm"),
    occupation: formData.get("occupation"),
    singleDuration: formData.get("singleDuration"),
    hobbies: formData.get("hobbies"),
    personality: formData.get("personality"),
    searchAgeRange: formData.get("searchAgeRange"),
    searchMaritalStatus: formData.getAll("searchMaritalStatus"),
    searchMaxChildren: formData.get("searchMaxChildren"),
    searchHeightRange: formData.get("searchHeightRange"),
    searchTribe: formData.get("searchTribe"),
    searchReligion: formData.get("searchReligion"),
    searchBodyType: formData.getAll("searchBodyType"),
    searchQualities: formData.get("searchQualities"),
    sensitiveDataConsent: formData.get("sensitiveDataConsent") === "on" ? true : undefined,
  });

  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      fieldErrors[String(issue.path[0])] = issue.message;
    }
    return { status: "error", fieldErrors, message: "Merci de corriger les champs indiqués." };
  }

  const supabase = createServiceRoleClient();

  const photoPortrait = formData.get("photoPortrait");
  const photoFull = formData.get("photoFull");
  const fieldErrors: Record<string, string> = {};

  if (!(photoPortrait instanceof File) || photoPortrait.size === 0) {
    fieldErrors.photoPortrait = "La photo portrait est requise.";
  }
  if (!(photoFull instanceof File) || photoFull.size === 0) {
    fieldErrors.photoFull = "La photo entière est requise.";
  }
  if (Object.keys(fieldErrors).length > 0) {
    return { status: "error", fieldErrors, message: "Merci d'ajouter vos deux photos." };
  }

  const photoPaths: string[] = [];

  if (photoPortrait instanceof File) {
    const { path, error } = await uploadPhoto(supabase, photoPortrait, "portrait");
    if (error) return { status: "error", message: error };
    if (path) photoPaths.push(path);
  }
  if (photoFull instanceof File) {
    const { path, error } = await uploadPhoto(supabase, photoFull, "entiere");
    if (error) return { status: "error", message: error };
    if (path) photoPaths.push(path);
  }

  const record = {
    first_name: parsed.data.firstName,
    last_name: parsed.data.lastName,
    gender: parsed.data.gender,
    birth_date: parsed.data.birthDate,
    country: parsed.data.country,
    city: parsed.data.city,
    email: parsed.data.email,
    phone: parsed.data.phone,
    years_in_country: parsed.data.yearsInCountry,
    marital_status: parsed.data.maritalStatus,
    children_count: parsed.data.childrenCount,
    tribe: parsed.data.tribe,
    religion: parsed.data.religion,
    sensitive_data_consent: true,
    height_cm: parsed.data.heightCm,
    occupation: parsed.data.occupation,
    single_duration: parsed.data.singleDuration,
    hobbies: parsed.data.hobbies,
    personality: parsed.data.personality,
    search_age_range: parsed.data.searchAgeRange,
    search_marital_status: parsed.data.searchMaritalStatus,
    search_max_children: parsed.data.searchMaxChildren,
    search_height_range: parsed.data.searchHeightRange,
    search_tribe: parsed.data.searchTribe,
    search_religion: parsed.data.searchReligion,
    search_body_type: parsed.data.searchBodyType,
    search_qualities: parsed.data.searchQualities,
  };

  const { data: existing } = await supabase
    .from("candidates")
    .select("id, photo_urls, status, is_paid")
    .ilike("email", parsed.data.email)
    .maybeSingle();

  const mergedPhotoPaths = [...(existing?.photo_urls ?? []), ...photoPaths];

  if (existing) {
    const { error } = await supabase
      .from("candidates")
      .update({
        ...record,
        photo_urls: mergedPhotoPaths,
        status: existing.status === "nouvelle_candidature" ? "en_qualification" : existing.status,
      })
      .eq("id", existing.id);

    if (error) {
      console.error("submitDossierCandidature: update failed", error);
      return { status: "error", message: "Une erreur est survenue. Merci de réessayer." };
    }
  } else {
    const { error } = await supabase.from("candidates").insert({
      ...record,
      photo_urls: photoPaths,
      status: "en_qualification",
    });

    if (error) {
      console.error("submitDossierCandidature: insert failed", error);
      return { status: "error", message: "Une erreur est survenue. Merci de réessayer." };
    }
  }

  await sendDossierConfirmationEmail(parsed.data.email, parsed.data.firstName);

  return {
    status: "success",
    canBook: existing?.is_paid === true,
    message: existing?.is_paid
      ? "Votre dossier a bien été reçu. La prise de rendez-vous est maintenant obligatoire pour finaliser votre candidature."
      : "Votre dossier a bien été reçu. Charlène l'examine et revient vers vous rapidement.",
  };
}
