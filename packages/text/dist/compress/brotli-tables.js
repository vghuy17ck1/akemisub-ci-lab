// Packed tables from google/brotli js/decode.js v1.2.1 (MIT, Copyright Google Inc.).
// Generated from decode.js; do not edit by hand.
/** RFC 7932 transform prefixes and suffixes, separated by '#'. */
export const TRANSFORM_PREFIX_SUFFIX = '# #s #, #e #.# the #.com/#\u00c2\u00a0# of # and # in # to #"#">#\n#]# for # a # that #. # with #\'# from # by #. The # on # as # is #ing #\n\t#:#ed #(# at #ly #="# of the #. This #,# not #er #al #=\'#ful #ive #less #est #ize #ous #';
/** Transform triplets (prefix id, type, suffix id), each char code minus 32. */
export const TRANSFORM_TRIPLETS = '     !! ! ,  *!  &!  " !  ) *   * -  ! # !  #!*!  +  ,$ !  -  %  .  / #   0  1 .  "   2  3!*   4%  ! # /   5  6  7  8 0  1 &   $   9 +   :  ;  < \'  !=  >  ?! 4  @ 4  2  &   A *# (   B  C& ) %  ) !*# *-% A +! *.  D! %\'  & E *6  F  G% ! *A *%  H! D  I!+!  J!+   K +- *4! A  L!*4  M  N +6  O!*% +.! K *G  P +%(  ! G *D +D  Q +# *K!*G!+D!+# +G +A +4!+% +K!+4!*D!+K!*K';
/** Context lookup for UTF8 mode, char code minus 32, then times 4. */
export const CONTEXT_UTF_MAP = "         !!  !                  \"#$##%#$&'##(#)#++++++++++((&*'##,---,---,-----,-----,-----&#'###.///.///./////./////./////&#'# ";
/** Run lengths (char code minus 32) of the UTF8 mode second-byte context, values 0 to 3 repeating. */
export const CONTEXT_UTF_RLE = "A/*  ':  & : $  \u0081 @";
