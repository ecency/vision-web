import {
  SUBMIT_DESCRIPTION_MAX_LENGTH,
  SUBMIT_TAG_MAX_LENGTH,
  SUBMIT_TITLE_MAX_LENGTH
} from "@/app/submit/_consts";
import { hasThreeSpeakEmbed } from "@/api/threespeak-embed";
import { DecentMemesEntry } from "@/api/decentmemes";
import { AiToolsMeta, BeneficiaryRoute, Entry } from "@/entities";
import { extractMetaData, metaPictures } from "@/utils";
import dayjs from "@/utils/dayjs";
import { postBodySummary } from "@ecency/render-helper";
import i18next from "i18next";
import {
  createContext,
  Dispatch,
  SetStateAction,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";
import isEqual from "react-fast-compare";
import {
  hasWordCharacter,
  isGeneratedDescription,
  plainTextDescription,
  savedDescription,
  usableDescription
} from "../_utils/content";
import type { PollSnapshot } from "@/features/polls";

interface PublishStateContextValue {
  title: string;
  content: string;
  setTitle: (value: string) => void;
  setContent: (value: string) => void;
  reward: string;
  setReward: (value: string) => void;
  beneficiaries: BeneficiaryRoute[];
  setBeneficiaries: Dispatch<SetStateAction<BeneficiaryRoute[]>>;
  /** Whether the support share of this post is decided: put in once, or left to a saved draft. */
  isSupportSettled: boolean;
  setIsSupportSettled: (value: boolean) => void;
  metaDescription: string;
  /** Sets the description from a loaded draft, template or post, or from a repair. */
  setMetaDescription: (value: string) => void;
  /** Sets the description the author typed, which the auto summary then leaves alone. */
  editMetaDescription: (value: string) => void;
  /** Sets a description loaded with its body, which keeps following the body if it is that body's auto summary. */
  loadMetaDescription: (value: string, body: string) => void;
  /** Whether the description is still the auto summary, not one the author wrote or loaded. */
  isMetaDescriptionAuto: () => boolean;
  /** The description the author wrote or loaded, "" while it is the auto summary. */
  authorDescription: string;
  schedule: Date | undefined;
  setSchedule: (value: Date | undefined) => void;
  clearSchedule: () => void;
  tags: string[];
  setTags: (value: string[]) => void;
  thumbnails: string[];
  selectedThumbnail: string;
  setSelectedThumbnail: (value: string) => void;
  clearAll: () => void;
  isReblogToCommunity: boolean;
  setIsReblogToCommunity: (value: boolean) => void;
  poll: any;
  setPoll: (value: any) => void;
  createDefaultPoll: () => void;
  postLinks: Entry[];
  setPostLinks: (value: Entry[]) => void;
  setEntryImages: Dispatch<SetStateAction<string[]>>;
  /** Sets the pictures loaded with their body, the first on top. Those of the body come and go with it. */
  loadImages: (images: string[], body: string) => void;
  location:
    | {
        coordinates: { lng: number; lat: number };
        address?: string;
      }
    | undefined;
  setLocation: (
    value:
      | {
          coordinates: { lng: number; lat: number };
          address?: string;
        }
      | undefined
  ) => void;
  clearLocation: () => void;
  skipAutoThumbnailSelection: boolean;
  clearSelectedThumbnail: () => void;
  hasThreeSpeakVideo: boolean;
  decentMemes: DecentMemesEntry[];
  addDecentMemesResult: (entry: DecentMemesEntry) => void;
  setDecentMemes: (entries: DecentMemesEntry[]) => void;
  clearDecentMemes: () => void;
  aiTools: AiToolsMeta;
  setAiTools: Dispatch<SetStateAction<AiToolsMeta>>;
  clearAiTools: () => void;
  appliedTemplateBody: string | null;
  setAppliedTemplateBody: (value: string | null) => void;
  /**
   * The tags of the draft as it was opened. Publish lets these through even where
   * the tag rules refuse them, since other clients (mobile) accept such tags.
   */
  loadedDraftTags: string[];
  setLoadedDraftTags: (value: string[]) => void;
  /** The hashtags of the text that were added as tags once. One the author took off stays off. */
  offeredHashtags: string[];
  setOfferedHashtags: Dispatch<SetStateAction<string[]>>;
  /**
   * Bumped by clearAll. Anything holding state derived from "the post that was
   * being written" - the autosave engine's draft binding above all - has to
   * drop it when this changes, or it stays bound to the previous post and
   * writes the next one over that post's draft.
   */
  clearGeneration: number;
}

const PublishStateContext = createContext<PublishStateContextValue | undefined>(undefined);

export function PublishStateProvider({ children }: { children: React.ReactNode }) {
  const [title, setStoredTitle] = useState<string>("");
  const [content, setContent] = useState<string>("");
  const [reward, setReward] = useState<string>("default");
  const [beneficiaries, setBeneficiaries] = useState<BeneficiaryRoute[]>([]);
  const [metaDescription, setStoredMetaDescription] = useState<string>("");
  const [schedule, setSchedule] = useState<Date | undefined>(undefined);
  const [tags, setStoredTags] = useState<string[]>([]);
  const [selectedThumbnail, setSelectedThumbnail] = useState<string>("");
  const [autoThumbnail, setAutoThumbnail] = useState<string>("");
  const [skipAutoThumbnailSelection, setSkipAutoThumbnailSelection] = useState<boolean>(false);
  const [isReblogToCommunity, setIsReblogToCommunity] = useState<boolean>(false);
  const [postLinks, setPostLinks] = useState<Entry[]>([]);
  const [entryImages, setEntryImages] = useState<string[]>([]);
  const [location, setLocation] = useState<
    | {
        coordinates: { lng: number; lat: number };
        address?: string;
      }
    | undefined
  >(undefined);
  const hasThreeSpeakVideo = useMemo(() => hasThreeSpeakEmbed(content), [content]);
  const [poll, setPoll] = useState<PollSnapshot | undefined>(undefined);
  const [isSupportSettled, setIsSupportSettled] = useState(false);
  const [decentMemes, setDecentMemes] = useState<DecentMemesEntry[]>([]);
  const [aiTools, setAiTools] = useState<AiToolsMeta>({});
  const [appliedTemplateBody, setAppliedTemplateBody] = useState<string | null>(null);
  const [loadedDraftTags, setLoadedDraftTags] = useState<string[]>([]);
  const [offeredHashtags, setOfferedHashtags] = useState<string[]>([]);
  const [clearGeneration, setClearGeneration] = useState(0);

  const clearDecentMemes = useCallback(() => setDecentMemes([]), []);
  const clearAiTools = useCallback(() => setAiTools({}), []);

  // Track each meme added to the post, keyed by its hosted image URL. Dropping
  // memes whose image was removed, and capping against Hive limits, both happen
  // at publish time (collectPresentMemeAttribution + enforceDecentMemesBeneficiary).
  const addDecentMemesResult = useCallback((entry: DecentMemesEntry) => {
    setDecentMemes((prev) => [...prev.filter((m) => m.imageUrl !== entry.imageUrl), entry]);
  }, []);

  const clearSchedule = useCallback(() => setSchedule(undefined), []);
  const clearSelectedThumbnail = useCallback(() => setSelectedThumbnail(""), []);
  const clearPostLinks = useCallback(() => setPostLinks([]), []);
  const clearEntryImages = useCallback(() => setEntryImages([]), []);
  const clearLocation = useCallback(() => setLocation(undefined), []);
  const clearPoll = useCallback(() => setPoll(undefined), [setPoll]);

  const setTitle = useCallback(
    (value: string) => setStoredTitle(value.slice(0, SUBMIT_TITLE_MAX_LENGTH)),
    [setStoredTitle]
  );

  // The summary last generated from the body, and whether the author has typed
  // a description since. Together they decide whether the description still
  // follows the body.
  const autoDescriptionRef = useRef("");
  const descriptionEditedRef = useRef(false);

  const setMetaDescription = useCallback(
    (value: string) => {
      // A value set from outside is judged on its own, never as a leftover summary
      // of whatever body the composer held before.
      autoDescriptionRef.current = "";
      descriptionEditedRef.current = false;
      setStoredMetaDescription(value.slice(0, SUBMIT_DESCRIPTION_MAX_LENGTH));
    },
    [setStoredMetaDescription]
  );

  const editMetaDescription = useCallback(
    (value: string) => {
      descriptionEditedRef.current = true;
      setStoredMetaDescription(value.slice(0, SUBMIT_DESCRIPTION_MAX_LENGTH));
    },
    [setStoredMetaDescription]
  );

  const loadMetaDescription = useCallback(
    (value: string, body: string) => {
      const loaded = value.slice(0, SUBMIT_DESCRIPTION_MAX_LENGTH);
      // A description saved while it followed its body keeps following it. Anything else was
      // written by the author and stays as it is.
      autoDescriptionRef.current = isGeneratedDescription(
        loaded,
        body,
        SUBMIT_DESCRIPTION_MAX_LENGTH
      )
        ? loaded
        : "";
      descriptionEditedRef.current = false;
      setStoredMetaDescription(loaded);
    },
    [setStoredMetaDescription]
  );

  // The equality clause is what normally answers: while the description follows the body,
  // the effect below keeps it equal to the stored auto summary. The first clause is belt
  // and braces for the moment before that effect has run, not a separate case to cover.
  const isMetaDescriptionAuto = useCallback(
    () =>
      !descriptionEditedRef.current &&
      (!usableDescription(metaDescription) || metaDescription === autoDescriptionRef.current),
    [metaDescription]
  );

  const sanitizeTags = useCallback((tagList: string[]) => {
    const trimmed = tagList.map((tag) => tag.slice(0, SUBMIT_TAG_MAX_LENGTH)).filter((tag) => tag);
    return Array.from(new Set(trimmed));
  }, []);

  const setTags = useCallback(
    (nextTags: string[]) => {
      setStoredTags(sanitizeTags(nextTags));
    },
    [sanitizeTags, setStoredTags]
  );

  useEffect(() => {
    if ((title?.length ?? 0) > SUBMIT_TITLE_MAX_LENGTH) {
      setTitle(title ?? "");
    }
  }, [setTitle, title]);

  useEffect(() => {
    if ((metaDescription?.length ?? 0) > SUBMIT_DESCRIPTION_MAX_LENGTH) {
      setMetaDescription(metaDescription ?? "");
    }
  }, [metaDescription, setMetaDescription]);

  useEffect(() => {
    const sanitized = sanitizeTags(tags ?? []);
    if (!isEqual(sanitized, tags)) {
      setStoredTags(sanitized);
    }
  }, [sanitizeTags, setStoredTags, tags]);

  const metadata = useMemo(() => {
    // One the page chose itself counts only as long as the post still has it.
    const initialImage =
      selectedThumbnail && selectedThumbnail !== autoThumbnail ? [selectedThumbnail] : [];
    const mergedImages = Array.from(new Set([...initialImage, ...(entryImages ?? [])]));

    return extractMetaData(content ?? "", {
      image: mergedImages,
      thumbnails: mergedImages
    });
  }, [content, selectedThumbnail, autoThumbnail, entryImages]);
  const thumbnails = useMemo(() => metadata.thumbnails ?? [], [metadata.thumbnails]);

  const createDefaultPoll = useCallback(
    () =>
      !poll &&
      setPoll({
        title: i18next.t("polls.default-title"),
        choices: [
          i18next.t("polls.choice-placeholder", { n: 1 }),
          i18next.t("polls.choice-placeholder", { n: 2 })
        ],
        voteChange: true,
        hideVotes: false,
        maxChoicesVoted: 1,
        filters: {
          accountAge: 1
        },
        endTime: dayjs().add(1, "day").toDate(),
        interpretation: "number_of_votes"
      }),
    [poll, setPoll]
  );

  // Keep an auto generated description in step with the body. Filling it only
  // while empty froze it at the first content update, which for a typed post is
  // its first letter. That value then left the composer through Back to Classic
  // Editor and drafts without ever reaching the validation step. A description
  // the author typed is left alone. So is one loaded from a draft, template or
  // post, unless it is too short to be meaningful.
  useEffect(() => {
    if (descriptionEditedRef.current) {
      return;
    }

    const followsBody =
      !usableDescription(metaDescription) || metaDescription === autoDescriptionRef.current;
    if (!followsBody) {
      return;
    }

    // The summariser returns nothing for an image only post or a long run with no spaces,
    // so fall back to the body as plain text. Generating both here, rather than repairing
    // the value later from the validation step, is what keeps it following the body.
    const generated = postBodySummary(content ?? "", SUBMIT_DESCRIPTION_MAX_LENGTH);
    // An image wrapped in HTML summarises to a fragment such as "![](", which reads as text
    // while saying nothing, so treat it as nothing and fall back with the rest.
    const summary = hasWordCharacter(generated) ? usableDescription(generated) : undefined;
    const next = (
      summary ?? plainTextDescription(content ?? "", SUBMIT_DESCRIPTION_MAX_LENGTH)
    ).slice(0, SUBMIT_DESCRIPTION_MAX_LENGTH);
    autoDescriptionRef.current = next;
    if (next !== metaDescription) {
      setStoredMetaDescription(next);
    }
  }, [content, metaDescription]);

  useEffect(() => {
    const isGone =
      !!selectedThumbnail &&
      selectedThumbnail === autoThumbnail &&
      !thumbnails.includes(selectedThumbnail);
    if (isGone || (!selectedThumbnail && thumbnails.length && !skipAutoThumbnailSelection)) {
      setSelectedThumbnail(thumbnails[0] ?? "");
      setAutoThumbnail(thumbnails[0] ?? "");
    }
  }, [thumbnails, selectedThumbnail, autoThumbnail, skipAutoThumbnailSelection]);

  useEffect(() => {
    if (selectedThumbnail && skipAutoThumbnailSelection) {
      setSkipAutoThumbnailSelection(false);
    }
  }, [selectedThumbnail, skipAutoThumbnailSelection, setSkipAutoThumbnailSelection]);

  // Chosen by the author it stays, also when the page had chosen the same one.
  const chooseThumbnail = useCallback((url: string) => {
    setSelectedThumbnail(url);
    setAutoThumbnail("");
  }, []);

  const _clearSelectedThumbnail = useCallback(() => {
    clearSelectedThumbnail();
    setSkipAutoThumbnailSelection(true);
  }, [clearSelectedThumbnail, setSkipAutoThumbnailSelection]);

  const loadImages = useCallback((saved: string[], body: string) => {
    const images = metaPictures(saved);
    const inBody = extractMetaData(body).thumbnails ?? [];
    const top = images[0] ?? "";
    setEntryImages(Array.from(new Set(images.filter((image) => !inBody.includes(image)))));
    setSelectedThumbnail(top);
    setAutoThumbnail(top === inBody[0] ? top : "");
  }, []);

  const clearAll = useCallback(() => {
    setTitle("");
    setContent("");
    setReward("default");
    setBeneficiaries([]);
    setIsSupportSettled(false);
    setMetaDescription("");
    clearSchedule();
    setTags([]);
    setSelectedThumbnail("");
    setAutoThumbnail("");
    setSkipAutoThumbnailSelection(false);
    clearPoll();
    clearPostLinks();
    clearEntryImages();
    clearLocation();
    clearDecentMemes();
    clearAiTools();
    setAppliedTemplateBody(null);
    setLoadedDraftTags([]);
    setOfferedHashtags([]);
    setIsReblogToCommunity(false);
    setClearGeneration((generation) => generation + 1);
  }, [
    setBeneficiaries,
    setContent,
    setMetaDescription,
    setReward,
    clearSchedule,
    setTags,
    setTitle,
    setSelectedThumbnail,
    setSkipAutoThumbnailSelection,
    clearPoll,
    clearPostLinks,
    clearEntryImages,
    clearLocation,
    clearDecentMemes,
    clearAiTools,
    setAppliedTemplateBody,
    setIsReblogToCommunity
  ]);

  return (
    <PublishStateContext.Provider
      value={{
        title,
        content,
        setTitle,
        setContent,
        reward,
        setReward,
        beneficiaries,
        setBeneficiaries,
        isSupportSettled,
        setIsSupportSettled,
        metaDescription,
        setMetaDescription,
        editMetaDescription,
        loadMetaDescription,
        isMetaDescriptionAuto,
        authorDescription: isMetaDescriptionAuto() ? "" : savedDescription(metaDescription),
        schedule,
        setSchedule,
        clearSchedule,
        tags,
        setTags,
        thumbnails,
        selectedThumbnail,
        setSelectedThumbnail: chooseThumbnail,
        clearAll,
        isReblogToCommunity,
        setIsReblogToCommunity,
        poll,
        setPoll,
        createDefaultPoll,
        postLinks,
        setPostLinks,
        setEntryImages,
        loadImages,
        location,
        setLocation,
        clearLocation,
        skipAutoThumbnailSelection,
        clearSelectedThumbnail: _clearSelectedThumbnail,
        hasThreeSpeakVideo,
        decentMemes,
        addDecentMemesResult,
        setDecentMemes,
        clearDecentMemes,
        aiTools,
        setAiTools,
        clearAiTools,
        appliedTemplateBody,
        setAppliedTemplateBody,
        loadedDraftTags,
        setLoadedDraftTags,
        offeredHashtags,
        setOfferedHashtags,
        clearGeneration
      }}
    >
      {children}
    </PublishStateContext.Provider>
  );
}

export function usePublishState() {
  const context = useContext(PublishStateContext);
  if (context === undefined) {
    throw new Error("usePublishState must be used within a PublishStateProvider");
  }
  return context;
}
