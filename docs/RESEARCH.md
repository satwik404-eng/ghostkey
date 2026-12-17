# Research methodology

## Acquisition and representation

The browser records one deliberate down–move–up gesture inside the drawing canvas. Pointer events outside its bounds are discarded, and leaving the capture surface terminates the current stroke. Coalesced events are consumed when the browser exposes them. Raw coordinates use canvas CSS pixels and relative event timestamps use milliseconds. Pressure is stored only when samples differ from the standard pointer fallback. Some trackpads expose no useful browser pressure signal. [Pointer Event coalescing](https://developer.mozilla.org/en-US/docs/Web/API/PointerEvent/getCoalescedEvents), [Pointer Event pressure](https://developer.mozilla.org/en-US/docs/Web/API/PointerEvent/pressure).

Preprocessing resolves equal timestamps, rejects unmeasurable trajectories, linearly interpolates 64 uniform time steps and normalises the origin and maximum axis span. The 16 channels include shape, horizontal and vertical increments, velocity, speed, acceleration, direction, turning, curvature, pauses, step length and duration. Log compression reduces the effect of extreme derivatives. Per-channel model standardisation is fitted on training data. Raw pressure is inspectable but stays outside the shared representation to preserve mouse/trackpad comparability. The lab shows acceleration and speed in pixels per second squared and pixels per second.

Translation and absolute size are intentionally weak class cues. Choose gestures with meaningful differences in direction and path. Training on a single input device or continuous recording session can inflate expected cross-session performance.

## Partitions and augmentation

Every fit starts with a snapshot of original IDs and separates training, validation and test before creating any variants. Duplicate originals are rejected on capture and checked again before partitioning. Completed runs store membership and held-out protocol. When used, explicit validation and test sessions stay wholly reserved. Otherwise a seeded stratified partition of development originals is used. Challenge recordings are excluded from optimisation and calibration. The same partitions are used by all six models within an experiment.

Variants may translate, uniformly scale, rotate slightly, add low coordinate noise, stretch or compress time, warp movement speed, irregularly subsample and apply controlled distortion. The default rotation and distortion strengths are zero. Preview three seeded draws in the lab. Training discards variants whose weighted feature distance to their parent approaches a competing training class. This guard only checks available examples. Semantic validity also depends on how the user defines each class and on visual review.

Neural training also uses a capped set of random, incomplete and reversed strokes derived from genuine training originals. A shape-distance guard discards generated negatives close to known genuine training gestures. The cap per challenge category is the count of original Invalid or unauthorised training samples. DTW continues to use original references.

## Models and optimisation

- **DTW–KNN** uses banded dynamic programming on position and weighted speed. The three closest original training references vote by inverse distance. Up to 128 original references per class bound runtime.
- **MLP, CNN, bidirectional GRU and Transformer** train directly with class cross-entropy.
- **Siamese CNN** shares one encoder across sampled same/different pairs and optimises contrastive distance. Class prototypes derived from training embeddings give class logits for validation and inference. Compare it against the corresponding supervised CNN across several independently collected sessions before concluding that metric learning helps.
- AdamW, cosine decay, validation early stopping, gradient clipping and reproducible experiment seeds are used. GPU kernels and wall-clock timings can still vary. Optuna tunes the learning rate on the same training/validation split when enabled. Best-weight checkpoints are reloaded on CPU and compared against the in-memory predictions.
- Classification still happens on the CPU once a model is activated. Training accelerates when CUDA or Metal is available. [PyTorch MPS backend](https://docs.pytorch.org/docs/main/notes/mps.html).

## Rejection and reporting

Validation fits a scalar temperature and separate grant thresholds for each class. A grant needs sufficient confidence, a lead over the runner-up and a distance inside that class's limit. Thresholds exclude any candidate that grants a different original validation class. When no threshold safely accepts even one validation example for a class, the policy denies that class. Random, incomplete and reversed variants of genuine validation strokes help select thresholds. The final test uses separately held-out originals and variants generated from those originals. Prototype and nearest-DTW distances use different scales.

The confusion matrix and class precision, recall and F1 use the top predicted class before applying rejection. FAR divides grants on denied-class test originals by the number of those originals. FRR divides denials on genuine test originals by genuine support. Accepted genuine gestures routed to the wrong role are counted separately. ROC scores use the summed authorised-class probability before gating. Reliability bins and ECE are computed over the held-out top-class confidence. CPU inference latency includes pointer preprocessing and the prediction decision. Export bytes are on-disk host checkpoints and include metadata and, for DTW, reference vectors.

The model recommendation prioritises avoiding validation false grants and wrong-role grants, then combines the worst genuine-class rejection rate with the rate of grants on generated validation challenges. This keeps a more frequent class from masking poor recognition of a rarer gesture. Overall genuine rejection, challenge grants, macro F1, CPU latency and checkpoint size break ties.

Neural Foundry supports several independent weight initialisations per architecture. Each start uses the same partition and training features. The same validation criteria select one calibrated checkpoint per architecture, with validation loss breaking ties. A restart budget increases training cost while keeping inference to one CPU model. Held-out examples are used after this selection. The Observatory compares the class-specific rules with the earlier shared threshold on those held-out examples. Keep a fresh final test session for any reported research claim if you use earlier test feedback to change the protocol.

PCA is fitted on original training embeddings. Held-out trajectories are transformed into that basis. Neural decision maps slice the inverse PCA plane, with rejected regions shown separately. DTW uses a clearly labelled nearest-centroid projection as a visual proxy, since its true decision surface depends on alignment. The loss surface evaluates training cross entropy or the Siamese pair loss along two seeded directions around a frozen checkpoint. The axes are parameter perturbations. Genuine recordings remain absent from visualisations until measured.

## Unknown-gesture protocol

For each reserved genuine test original, the system generates random, incomplete, similar, reversed, fast and slow variants. The last two probe time-scale sensitivity and need not imply different authorisation intent. Collect recorded challenges under a deny-role class using the matching protocol label. Select the consent checkbox before recording a volunteer gesture. The Observatory reports real recorded and generated counts separately. A small feature set or a few successes is insufficient to infer identity verification. Recorders should treat the public and administrator interfaces as an experiment rather than emergency infrastructure.
